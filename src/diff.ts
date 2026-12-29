import type { ReviewComment } from './types.js';

const HUNK_HEADER_PATTERN = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

export type AnnotatedPatch = {
  annotated: string;
  validLines: Set<number>;
  addedLines: Set<number>;
};

export function annotatePatch(patch: string): AnnotatedPatch {
  const validLines = new Set<number>();
  const addedLines = new Set<number>();
  const output: string[] = [];
  let newLine = 0;
  let inHunk = false;

  for (const rawLine of patch.split('\n')) {
    const hunkMatch = HUNK_HEADER_PATTERN.exec(rawLine);
    if (hunkMatch?.[1]) {
      newLine = Number.parseInt(hunkMatch[1], 10);
      inHunk = true;
      output.push(rawLine);
      continue;
    }

    if (!inHunk) {
      output.push(rawLine);
      continue;
    }

    if (rawLine.startsWith('+')) {
      validLines.add(newLine);
      addedLines.add(newLine);
      output.push(`L${newLine} | ${rawLine}`);
      newLine += 1;
      continue;
    }

    if (rawLine.startsWith('-')) {
      output.push(`     | ${rawLine}`);
      continue;
    }

    if (rawLine.startsWith('\\')) {
      output.push(`     | ${rawLine}`);
      continue;
    }

    validLines.add(newLine);
    output.push(`L${newLine} | ${rawLine}`);
    newLine += 1;
  }

  return {
    annotated: output.join('\n'),
    validLines,
    addedLines,
  };
}

export type FilterCommentsResult = {
  valid: ReviewComment[];
  dropped: Array<{ comment: ReviewComment; reason: string }>;
};

export function filterValidComments(
  comments: readonly ReviewComment[],
  validLinesByFile: ReadonlyMap<string, ReadonlySet<number>>,
): FilterCommentsResult {
  const valid: ReviewComment[] = [];
  const dropped: Array<{ comment: ReviewComment; reason: string }> = [];
  const seen = new Set<string>();

  for (const comment of comments) {
    const normalizedPath = comment.path.replace(/^\.\/+/, '');
    const validLines = validLinesByFile.get(normalizedPath);
    if (!validLines) {
      dropped.push({ comment, reason: `file "${comment.path}" is not in the reviewed diff` });
      continue;
    }

    if (!validLines.has(comment.line)) {
      dropped.push({
        comment,
        reason: `line ${comment.line} is not part of the diff for "${normalizedPath}"`,
      });
      continue;
    }

    const dedupeKey = `${normalizedPath}:${comment.line}:${comment.body.trim()}`;
    if (seen.has(dedupeKey)) {
      dropped.push({ comment, reason: 'duplicate comment' });
      continue;
    }

    seen.add(dedupeKey);
    valid.push({
      path: normalizedPath,
      line: comment.line,
      body: comment.body.trim(),
    });
  }

  return { valid, dropped };
}
