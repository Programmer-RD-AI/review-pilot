import * as core from '@actions/core';
import type * as github from '@actions/github';
import { MAX_FILE_CONTEXT_CHARS, UNBOUNDED_MAX_CHANGES } from './constants.js';
import { annotatePatch } from './diff.js';
import type {
  Config,
  CustomContext,
  FileChange,
  FileChangesResult,
  PRInteractions,
} from './types.js';
import { parseQueryParams, shouldExcludeFile } from './utils.js';

export type OctokitClient = ReturnType<typeof github.getOctokit>;

async function getFileContent(
  octokitClient: OctokitClient,
  context: CustomContext,
  filePath: string,
  ref: string,
): Promise<string> {
  try {
    const response = await octokitClient.rest.repos.getContent({
      owner: context.repoOwner,
      repo: context.repo,
      path: filePath,
      ref,
      mediaType: {
        format: 'raw',
      },
    });
    const rawData: unknown = response.data;
    if (typeof rawData !== 'string') {
      return '';
    }
    if (rawData.length > MAX_FILE_CONTEXT_CHARS) {
      return `${rawData.slice(0, MAX_FILE_CONTEXT_CHARS)}\n... [truncated]`;
    }
    return rawData;
  } catch (error) {
    core.warning(`Skipping file context for "${filePath}": ${(error as Error).message}`);
    return '';
  }
}

export async function getFileChanges(
  octokitClient: OctokitClient,
  context: CustomContext,
  config: Config,
): Promise<FileChangesResult> {
  const files = await octokitClient.paginate(octokitClient.rest.pulls.listFiles, {
    owner: context.repoOwner,
    repo: context.repo,
    pull_number: context.prNumber,
    per_page: 100,
  });

  const fileChanges: FileChange[] = [];
  const validLinesByFile = new Map<string, Set<number>>();

  for (const file of files) {
    if (config.maxChanges !== UNBOUNDED_MAX_CHANGES && file.changes > config.maxChanges) {
      core.info(`Skipping oversized file (${file.changes} changes): ${file.filename}`);
      continue;
    }

    if (shouldExcludeFile(file.filename)) {
      core.info(`Skipping generated/build file: ${file.filename}`);
      continue;
    }

    if (!file.patch) {
      core.info(`Skipping file without textual diff: ${file.filename}`);
      continue;
    }

    const { annotated, validLines } = annotatePatch(file.patch);
    if (validLines.size === 0) {
      continue;
    }

    const ref = parseQueryParams(file.contents_url)['ref'] ?? context.headSha;
    const fileContext =
      file.status === 'removed'
        ? ''
        : await getFileContent(octokitClient, context, file.filename, ref);

    validLinesByFile.set(file.filename, validLines);
    fileChanges.push({
      fileName: file.filename,
      status: file.status,
      additions: file.additions,
      deletions: file.deletions,
      changes: file.changes,
      annotatedDiff: annotated,
      context: fileContext,
    });
  }

  return {
    files: fileChanges,
    validLinesByFile,
  };
}

export async function getPRInteractions(
  octokitClient: OctokitClient,
  context: CustomContext,
): Promise<PRInteractions> {
  const [issueComments, reviewComments, reviews] = await Promise.all([
    octokitClient.paginate(octokitClient.rest.issues.listComments, {
      owner: context.repoOwner,
      repo: context.repo,
      issue_number: context.prNumber,
      per_page: 100,
    }),
    octokitClient.paginate(octokitClient.rest.pulls.listReviewComments, {
      owner: context.repoOwner,
      repo: context.repo,
      pull_number: context.prNumber,
      per_page: 100,
    }),
    octokitClient.paginate(octokitClient.rest.pulls.listReviews, {
      owner: context.repoOwner,
      repo: context.repo,
      pull_number: context.prNumber,
      per_page: 100,
    }),
  ]);

  return {
    issueComments: issueComments.map((c) => ({
      author: c.user?.login ?? 'unknown',
      body: c.body ?? '',
    })),
    reviewComments: reviewComments.map((c) => ({
      author: c.user?.login ?? 'unknown',
      path: c.path,
      line: c.line ?? c.original_line ?? null,
      body: c.body,
    })),
    reviews: reviews.map((r) => ({
      author: r.user?.login ?? 'unknown',
      state: r.state,
      body: r.body,
    })),
  };
}
