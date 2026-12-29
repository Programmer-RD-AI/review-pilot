import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  extractJsonObject,
  generateReview,
  parseOpencodeEvents,
} from '../src/clients/opencode.js';

describe('parseOpencodeEvents', () => {
  it('concatenates text parts from NDJSON events', () => {
    const stdout = [
      JSON.stringify({ type: 'step_start' }),
      JSON.stringify({ type: 'text', part: { text: '{"summary":"ok",' } }),
      JSON.stringify({ type: 'text', part: { text: '"event":"APPROVE","comments":[]}' } }),
      JSON.stringify({ type: 'step_finish' }),
    ].join('\n');

    const parsed = parseOpencodeEvents(stdout);
    assert.equal(parsed.errorMessage, undefined);
    assert.equal(parsed.text, '{"summary":"ok","event":"APPROVE","comments":[]}');
  });

  it('formats free-tier rate limit errors with remediation', () => {
    const stdout = JSON.stringify({
      type: 'error',
      error: {
        type: 'provider.free-limit',
        status: 429,
        message: 'Free usage limit reached.',
      },
    });

    const parsed = parseOpencodeEvents(stdout);
    assert.ok(parsed.errorMessage);
    assert.match(parsed.errorMessage, /apiKey/);
    assert.match(parsed.errorMessage, /OPENCODE_API_KEY/);
    assert.match(parsed.errorMessage, /model/);
  });
});

describe('extractJsonObject', () => {
  const cases = [
    {
      name: 'parses raw JSON directly',
      input: '{"summary":"clean","event":"APPROVE","comments":[]}',
    },
    {
      name: 'extracts JSON from markdown code fences',
      input: 'Here is the review:\n```json\n{"summary":"clean","event":"APPROVE","comments":[]}\n```',
    },
    {
      name: 'extracts first balanced JSON object from surrounding prose',
      input: 'Review complete: {"summary":"braces {ok}","event":"COMMENT","comments":[]} thanks.',
    },
  ];

  for (const tc of cases) {
    it(tc.name, () => {
      const parsed = extractJsonObject(tc.input) as Record<string, unknown>;
      assert.equal(typeof parsed['summary'], 'string');
    });
  }

  it('throws on empty or non-JSON responses', () => {
    assert.throws(() => extractJsonObject(''), /empty response/i);
    assert.throws(() => extractJsonObject('no json here'), /valid JSON object/i);
  });
});

describe('generateReview with fake opencode binary', () => {
  function makeFakeBinary(scriptBody: string): { dir: string; binPath: string } {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'review-pilot-test-'));
    const binPath = path.join(dir, 'fake-opencode');
    writeFileSync(binPath, `#!/usr/bin/env node\n${scriptBody}\n`, 'utf8');
    chmodSync(binPath, 0o755);
    return { dir, binPath };
  }

  it('passes stdin, denies permissions in config, and validates JSON output', async () => {
    const { dir, binPath } = makeFakeBinary(`
      const fs = require('node:fs');
      const stdin = fs.readFileSync(0, 'utf8');
      const config = JSON.parse(process.env.OPENCODE_CONFIG_CONTENT || '{}');
      if (config.permission?.['*'] !== 'deny') {
        process.stderr.write('missing deny-all permission');
        process.exit(2);
      }
      if (!stdin.includes('TEST_PROMPT_MARKER')) {
        process.stderr.write('missing prompt stdin');
        process.exit(3);
      }
      const review = {
        summary: 'Found one null dereference.',
        event: 'REQUEST_CHANGES',
        comments: [{ path: 'src/index.ts', line: 12, body: '[Bug] Check null before access.' }],
      };
      console.log(JSON.stringify({ type: 'text', part: { text: JSON.stringify(review) } }));
    `);

    try {
      const result = await generateReview({
        model: 'opencode/big-pickle',
        prompt: 'TEST_PROMPT_MARKER',
        binaryPath: binPath,
      });
      assert.equal(result.event, 'REQUEST_CHANGES');
      assert.equal(result.comments.length, 1);
      assert.equal(result.comments[0]?.line, 12);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('fails fast when OpenCode returns schema-invalid JSON', async () => {
    const { dir, binPath } = makeFakeBinary(`
      console.log(JSON.stringify({
        type: 'text',
        part: { text: JSON.stringify({ summary: 'bad', event: 'INVALID', comments: [] }) },
      }));
    `);

    try {
      await assert.rejects(
        () =>
          generateReview({
            model: 'opencode/big-pickle',
            prompt: 'hi',
            binaryPath: binPath,
          }),
        /does not match the review schema/i,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('surfaces free-tier rate-limit error events cleanly', async () => {
    const { dir, binPath } = makeFakeBinary(`
      console.log(JSON.stringify({
        type: 'error',
        error: { type: 'provider.free-limit', status: 429, message: 'Free usage limit reached.' },
      }));
      process.exit(1);
    `);

    try {
      await assert.rejects(
        () =>
          generateReview({
            model: 'opencode/big-pickle',
            prompt: 'hi',
            binaryPath: binPath,
          }),
        /OPENCODE_API_KEY/,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
