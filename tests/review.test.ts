import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { createReview } from '../src/api/pullRequestReview.js';
import { getConfig } from '../src/config.js';
import type { OctokitClient } from '../src/data.js';
import { buildPrReviewPrompt } from '../src/prompts/basePrompt.js';
import type { CustomContext } from '../src/types.js';
import { resolveCustomInstructions, shouldExcludeFile } from '../src/utils.js';

describe('shouldExcludeFile', () => {
  const cases = [
    { file: 'dist/index.js', excluded: true },
    { file: 'packages/web/node_modules/pkg/index.js', excluded: true },
    { file: 'assets/app.min.js', excluded: true },
    { file: 'package-lock.json', excluded: true },
    { file: 'src/clients/opencode.ts', excluded: false },
    { file: 'README.md', excluded: false },
  ];

  for (const tc of cases) {
    it(`${tc.file} -> ${tc.excluded}`, () => {
      assert.equal(shouldExcludeFile(tc.file), tc.excluded);
    });
  }
});

describe('resolveCustomInstructions', () => {
  it('returns undefined for blank input', async () => {
    assert.equal(await resolveCustomInstructions('   '), undefined);
  });

  it('returns inline text when input is neither a URL nor an existing file', async () => {
    assert.equal(
      await resolveCustomInstructions('Prioritize SQL injection checks.'),
      'Prioritize SQL injection checks.',
    );
  });

  it('reads allowed local instruction files', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'review-pilot-guide-'));
    const filePath = path.join(dir, 'guide.txt');
    writeFileSync(filePath, 'Check auth middleware.', 'utf8');
    try {
      assert.equal(await resolveCustomInstructions(filePath), 'Check auth middleware.');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('buildPrReviewPrompt', () => {
  it('includes PR context, existing interactions, custom instructions, and level guidance', () => {
    const prompt = buildPrReviewPrompt({
      prTitle: 'Switch to OpenCode',
      prDescription: 'Replaces Gemini client.',
      level: 'LOW',
      customInstructions: 'Check token handling.',
      files: [
        {
          fileName: 'src/app.ts',
          status: 'modified',
          additions: 1,
          deletions: 0,
          changes: 1,
          annotatedDiff: '@@ -1,1 +1,2 @@\nL1 |  const a = 1;\nL2 | +const b = 2;',
          context: 'const a = 1;\nconst b = 2;',
        },
      ],
      interactions: {
        issueComments: [{ author: 'alice', body: 'Looks promising' }],
        reviewComments: [{ author: 'bob', path: 'src/app.ts', line: 2, body: 'Rename b' }],
        reviews: [{ author: 'carol', state: 'COMMENTED', body: 'Left one note' }],
      },
    });

    assert.match(prompt, /Review depth: LOW/);
    assert.match(prompt, /Check token handling\./);
    assert.match(prompt, /bob on src\/app\.ts:2: Rename b/);
    assert.match(prompt, /L2 \| \+const b = 2;/);
    assert.doesNotMatch(prompt, /â†|âœ…|ðŸ/);
  });
});

describe('createReview', () => {
  const context: CustomContext = {
    prNodeId: 'PR_1',
    prTitle: 'Test PR',
    prDescription: '',
    headSha: 'abc123',
    repoOwner: 'prdai',
    repo: 'review-pilot',
    prNumber: 9,
  };

  it('falls back from APPROVE to COMMENT when GitHub rejects approval permissions', async () => {
    const calls: Array<Record<string, unknown>> = [];
    const fakeOctokit = {
      rest: {
        pulls: {
          createReview: (payload: Record<string, unknown>) => {
            calls.push(payload);
            if (payload['event'] === 'APPROVE') {
              const err = new Error('GitHub Actions is not permitted to approve pull requests.');
              (err as Error & { status: number }).status = 422;
              return Promise.reject(err);
            }
            return Promise.resolve({ data: {} });
          },
        },
      },
    } as unknown as OctokitClient;

    const event = await createReview(fakeOctokit, context, 'Looks good.', 'APPROVE', []);
    assert.equal(event, 'COMMENT');
    assert.equal(calls.length, 2);
    assert.equal(calls[0]?.['event'], 'APPROVE');
    assert.equal(calls[1]?.['event'], 'COMMENT');
  });
});

describe('getConfig', () => {
  async function withInputEnv<T>(
    overrides: Record<string, string | undefined>,
    fn: () => Promise<T>,
  ): Promise<T> {
    const keys = [
      'INPUT_TOKEN',
      'INPUT_MODEL',
      'INPUT_APIKEY',
      'INPUT_OPENCODEVERSION',
      'INPUT_CUSTOMINSTRUCTIONURI',
      'INPUT_LEVEL',
      'INPUT_MAXCHANGES',
      'OPENCODE_API_KEY',
    ];
    const saved = new Map<string, string | undefined>();
    for (const key of keys) {
      saved.set(key, process.env[key]);
      delete process.env[key];
    }
    for (const [key, value] of Object.entries(overrides)) {
      if (value !== undefined) {
        process.env[key] = value;
      }
    }
    try {
      return await fn();
    } finally {
      for (const [key, value] of saved.entries()) {
        if (value === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = value;
        }
      }
    }
  }

  it('defaults to OpenCode free-tier model without requiring apiKey', async () => {
    const config = await withInputEnv({ INPUT_TOKEN: 'ghs_test' }, () => getConfig());
    assert.equal(config.model, 'opencode/big-pickle');
    assert.equal(config.apiKey, undefined);
    assert.equal(config.level, 'HIGH');
    assert.equal(config.maxChanges, 1000);
  });

  it('accepts -1 as unbounded maxChanges and rejects invalid values', async () => {
    const unbounded = await withInputEnv(
      { INPUT_TOKEN: 'ghs_test', INPUT_MAXCHANGES: '-1', INPUT_LEVEL: 'low' },
      () => getConfig(),
    );
    assert.equal(unbounded.maxChanges, -1);
    assert.equal(unbounded.level, 'LOW');

    await assert.rejects(
      () => withInputEnv({ INPUT_TOKEN: 'ghs_test', INPUT_LEVEL: 'EXTREME' }, () => getConfig()),
      /Invalid review level/,
    );
    await assert.rejects(
      () => withInputEnv({ INPUT_TOKEN: 'ghs_test', INPUT_MAXCHANGES: '0' }, () => getConfig()),
      /Invalid maxChanges/,
    );
  });
});
