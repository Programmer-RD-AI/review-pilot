import { spawn } from 'node:child_process';
import { accessSync, constants as fsConstants, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as core from '@actions/core';
import {
  DEFAULT_OPENCODE_CLI_VERSION,
  OPENCODE_INSTALL_TIMEOUT_MS,
  OPENCODE_TIMEOUT_MS,
} from '../constants.js';
import { ReviewCommentsSchema } from '../schemas/reviewerSchema.js';
import type { ReviewComments } from '../types.js';

const VERSION_PATTERN = /^[a-zA-Z0-9._-]+$/;

// Deny all agent tools so untrusted PR diffs cannot execute commands or read runner secrets.
const READ_ONLY_OPENCODE_CONFIG = JSON.stringify({
  permission: {
    '*': 'deny',
  },
});

export type GenerateReviewOptions = {
  model: string;
  prompt: string;
  apiKey?: string | undefined;
  opencodeVersion?: string | undefined;
  timeoutMs?: number | undefined;
  binaryPath?: string | undefined;
};

export type ParsedOpencodeEvents = {
  text: string;
  errorMessage: string | undefined;
};

function isExecutable(filePath: string): boolean {
  if (!existsSync(filePath)) {
    return false;
  }
  try {
    accessSync(filePath, fsConstants.X_OK);
    return true;
  } catch {
    return process.platform === 'win32';
  }
}

function findInPath(command: string): string | undefined {
  const pathEnv = process.env['PATH'];
  if (!pathEnv) {
    return undefined;
  }
  const extensions = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : [''];
  for (const dir of pathEnv.split(path.delimiter)) {
    if (!dir) {
      continue;
    }
    for (const ext of extensions) {
      const candidate = path.join(dir, `${command}${ext}`);
      if (isExecutable(candidate)) {
        return candidate;
      }
    }
  }
  return undefined;
}

export async function resolveOpencodeBinary(
  version: string = DEFAULT_OPENCODE_CLI_VERSION,
): Promise<string> {
  const envBin = process.env['OPENCODE_BIN']?.trim();
  if (envBin) {
    if (!isExecutable(envBin)) {
      throw new Error(`OPENCODE_BIN points to "${envBin}", which does not exist or is not executable.`);
    }
    return envBin;
  }

  const fromPath = findInPath('opencode');
  if (fromPath) {
    return fromPath;
  }

  const binaryName = process.platform === 'win32' ? 'opencode.exe' : 'opencode';
  const homeBin = path.join(os.homedir(), '.opencode', 'bin', binaryName);
  if (isExecutable(homeBin)) {
    return homeBin;
  }

  if (!VERSION_PATTERN.test(version)) {
    throw new Error(
      `Invalid opencodeVersion "${version}". Use a valid npm version or dist-tag such as "2.7.0" or "latest".`,
    );
  }

  const tempRoot = process.env['RUNNER_TEMP'] || os.tmpdir();
  const installDir = path.join(tempRoot, 'review-pilot-opencode', version);
  const installedBin = path.join(
    installDir,
    'node_modules',
    '.bin',
    process.platform === 'win32' ? 'opencode.cmd' : 'opencode',
  );
  if (isExecutable(installedBin)) {
    return installedBin;
  }

  core.info(`Installing @opencode/cli@${version}...`);
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const result = await runCommandWithStdin(
    npmCmd,
    ['install', '--no-audit', '--no-fund', '--no-save', '--prefix', installDir, `@opencode/cli@${version}`],
    '',
    {
      ...process.env,
      NPM_CONFIG_UPDATE_NOTIFIER: 'false',
    },
    OPENCODE_INSTALL_TIMEOUT_MS,
  );

  if (result.exitCode !== 0 || !isExecutable(installedBin)) {
    const details = result.stderr.trim() || result.stdout.trim() || `exit code ${result.exitCode}`;
    throw new Error(
      `Failed to install @opencode/cli@${version}: ${details}. Install opencode on PATH or set OPENCODE_BIN.`,
    );
  }

  return installedBin;
}

function formatOpencodeError(errorObj: Record<string, unknown>): string {
  const type = typeof errorObj['type'] === 'string' ? errorObj['type'] : 'unknown';
  const message = typeof errorObj['message'] === 'string' ? errorObj['message'] : 'OpenCode request failed.';
  const status = typeof errorObj['status'] === 'number' ? errorObj['status'] : undefined;

  if (type === 'provider.free-limit' || status === 429) {
    return (
      `OpenCode rate or free-tier limit reached (${message}). ` +
      'Provide an OpenCode Console or Go key via the `apiKey` input (or `OPENCODE_API_KEY` env var), ' +
      'or switch `model` to another provider/model.'
    );
  }

  return `OpenCode error (${type}): ${message}`;
}

export function parseOpencodeEvents(stdout: string): ParsedOpencodeEvents {
  const textParts: string[] = [];
  let errorMessage: string | undefined;

  for (const rawLine of stdout.split('\n')) {
    const line = rawLine.trim();
    if (!line.startsWith('{')) {
      continue;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      continue;
    }

    if (typeof parsed !== 'object' || parsed === null) {
      continue;
    }

    const event = parsed as Record<string, unknown>;
    if (event['type'] === 'text' && typeof event['part'] === 'object' && event['part'] !== null) {
      const part = event['part'] as Record<string, unknown>;
      if (typeof part['text'] === 'string') {
        textParts.push(part['text']);
      }
      continue;
    }

    if (event['type'] === 'error' && typeof event['error'] === 'object' && event['error'] !== null) {
      errorMessage = formatOpencodeError(event['error'] as Record<string, unknown>);
    }
  }

  return {
    text: textParts.join(''),
    errorMessage,
  };
}

function findBalancedJsonObject(input: string): string | undefined {
  let start = -1;
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      continue;
    }

    if (ch === '{') {
      if (depth === 0) {
        start = i;
      }
      depth += 1;
      continue;
    }

    if (ch === '}' && depth > 0) {
      depth -= 1;
      if (depth === 0 && start !== -1) {
        return input.slice(start, i + 1);
      }
    }
  }

  return undefined;
}

function tryParseJson(input: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(input) };
  } catch {
    return { ok: false };
  }
}

export function extractJsonObject(rawText: string): unknown {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error('OpenCode returned an empty response.');
  }

  const direct = tryParseJson(trimmed);
  if (direct.ok) {
    return direct.value;
  }

  const fenceMatch = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  if (fenceMatch?.[1]) {
    const fenced = tryParseJson(fenceMatch[1].trim());
    if (fenced.ok) {
      return fenced.value;
    }
  }

  const candidate = findBalancedJsonObject(trimmed);
  if (candidate) {
    try {
      return JSON.parse(candidate);
    } catch (error) {
      throw new Error(`Failed to parse JSON object from OpenCode output: ${(error as Error).message}`, {
        cause: error,
      });
    }
  }

  throw new Error(`OpenCode response did not contain a valid JSON object: ${trimmed.slice(0, 300)}`);
}

function runCommandWithStdin(
  binary: string,
  args: string[],
  stdinText: string,
  env: NodeJS.ProcessEnv,
  timeoutMs: number,
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, {
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: process.platform === 'win32' && binary.endsWith('.cmd'),
    });

    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGTERM');
      setTimeout(() => child.kill('SIGKILL'), 5000).unref();
    }, timeoutMs);

    child.stdout.on('data', (chunk: Buffer) => stdoutChunks.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => stderrChunks.push(chunk));

    child.on('error', (error) => {
      clearTimeout(timer);
      reject(new Error(`Failed to spawn opencode binary "${binary}": ${error.message}`, { cause: error }));
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      const stdout = Buffer.concat(stdoutChunks).toString('utf8');
      const stderr = Buffer.concat(stderrChunks).toString('utf8');
      if (timedOut) {
        reject(new Error(`OpenCode timed out after ${timeoutMs}ms.`));
        return;
      }
      resolve({ exitCode: code ?? 1, stdout, stderr });
    });

    child.stdin.on('error', () => {
      // Ignore EPIPE when the child exits before reading all of stdin.
    });
    child.stdin.end(stdinText, 'utf8');
  });
}

export async function generateReview(options: GenerateReviewOptions): Promise<ReviewComments> {
  const binary =
    options.binaryPath ??
    (await resolveOpencodeBinary(options.opencodeVersion ?? DEFAULT_OPENCODE_CLI_VERSION));

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    OPENCODE_CONFIG_CONTENT: READ_ONLY_OPENCODE_CONFIG,
  };
  if (options.apiKey) {
    env['OPENCODE_API_KEY'] = options.apiKey;
  }

  const args = ['run', '--standalone', '--archived', '--format', 'json', '--model', options.model];
  const timeoutMs = options.timeoutMs ?? OPENCODE_TIMEOUT_MS;
  const result = await runCommandWithStdin(binary, args, options.prompt, env, timeoutMs);

  const parsed = parseOpencodeEvents(result.stdout);
  if (parsed.errorMessage) {
    throw new Error(parsed.errorMessage);
  }

  if (result.exitCode !== 0) {
    const details = result.stderr.trim() || result.stdout.trim() || `exit code ${result.exitCode}`;
    throw new Error(`OpenCode exited with code ${result.exitCode}: ${details}`);
  }

  const jsonPayload = extractJsonObject(parsed.text);
  const validation = ReviewCommentsSchema.safeParse(jsonPayload);
  if (!validation.success) {
    const issues = validation.error.issues
      .map((issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`)
      .join('; ');
    throw new Error(`OpenCode returned JSON that does not match the review schema: ${issues}`);
  }

  return validation.data;
}
