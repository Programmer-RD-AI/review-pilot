import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { annotatePatch, filterValidComments } from '../src/diff.js';

describe('annotatePatch', () => {
  it('numbers context and added lines accurately across multiple hunks', () => {
    const patch = [
      '@@ -10,3 +10,5 @@ function greet() {',
      ' const prefix = "hi";',
      '-const oldName = "a";',
      '+const name = "b";',
      '+const suffix = "!";',
      ' return prefix + name + suffix;',
      '@@ -30,2 +32,3 @@ function bye() {',
      ' return "bye";',
      '+// trailing',
    ].join('\n');

    const result = annotatePatch(patch);
    assert.deepEqual([...result.validLines], [10, 11, 12, 13, 32, 33]);
    assert.deepEqual([...result.addedLines], [11, 12, 33]);
    assert.match(result.annotated, /^L11 \| \+const name = "b";$/m);
    assert.match(result.annotated, /^     \| -const oldName = "a";$/m);
    assert.match(result.annotated, /^L33 \| \+\/\/ trailing$/m);
  });

  it('ignores no-newline markers without advancing new-file line numbers', () => {
    const patch = [
      '@@ -1,2 +1,2 @@',
      '-old',
      '\\ No newline at end of file',
      '+new',
      '\\ No newline at end of file',
    ].join('\n');

    const result = annotatePatch(patch);
    assert.deepEqual([...result.validLines], [1]);
    assert.deepEqual([...result.addedLines], [1]);
  });
});

describe('filterValidComments', () => {
  const validLines = new Map<string, Set<number>>([['src/app.ts', new Set([10, 11, 12])]]);

  const cases = [
    {
      name: 'keeps valid comments and strips leading ./ from paths',
      input: [{ path: './src/app.ts', line: 11, body: ' [Bug] Null deref ' }],
      expectedValid: [{ path: 'src/app.ts', line: 11, body: '[Bug] Null deref' }],
      expectedDropped: 0,
    },
    {
      name: 'drops comments targeting files outside the reviewed diff',
      input: [{ path: 'src/other.ts', line: 10, body: '[Bug] Missing check' }],
      expectedValid: [],
      expectedDropped: 1,
    },
    {
      name: 'drops comments targeting line numbers outside diff hunks',
      input: [{ path: 'src/app.ts', line: 99, body: '[Bug] Out of hunk' }],
      expectedValid: [],
      expectedDropped: 1,
    },
    {
      name: 'deduplicates identical comments on the same file and line',
      input: [
        { path: 'src/app.ts', line: 10, body: '[Security] Escape HTML' },
        { path: 'src/app.ts', line: 10, body: '[Security] Escape HTML' },
      ],
      expectedValid: [{ path: 'src/app.ts', line: 10, body: '[Security] Escape HTML' }],
      expectedDropped: 1,
    },
  ];

  for (const tc of cases) {
    it(tc.name, () => {
      const result = filterValidComments(tc.input, validLines);
      assert.deepEqual(result.valid, tc.expectedValid);
      assert.equal(result.dropped.length, tc.expectedDropped);
    });
  }
});
