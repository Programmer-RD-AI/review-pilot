import * as core from '@actions/core';
import type { OctokitClient } from '../data.js';
import type { CustomContext, ReviewComment, ReviewEventType } from '../types.js';

function isApprovalPermissionError(error: unknown): boolean {
  const status = (error as { status?: number } | undefined)?.status;
  const message = (error as { message?: string } | undefined)?.message ?? '';
  if (status !== 403 && status !== 422) {
    return false;
  }
  return /approve/i.test(message);
}

export async function createReview(
  octokitClient: OctokitClient,
  context: CustomContext,
  summary: string,
  event: ReviewEventType,
  comments: readonly ReviewComment[],
): Promise<ReviewEventType> {
  const formattedComments = comments.map((comment) => ({
    path: comment.path,
    line: comment.line,
    side: 'RIGHT' as const,
    body: comment.body,
  }));

  const payload = {
    owner: context.repoOwner,
    repo: context.repo,
    pull_number: context.prNumber,
    commit_id: context.headSha,
    body: summary,
    event,
    comments: formattedComments,
  };

  try {
    await octokitClient.rest.pulls.createReview(payload);
    return event;
  } catch (error) {
    if (event !== 'APPROVE' || !isApprovalPermissionError(error)) {
      throw error;
    }

    core.warning(
      'GitHub rejected APPROVE due to repository or token permissions; submitting review as COMMENT instead.',
    );
    await octokitClient.rest.pulls.createReview({
      ...payload,
      event: 'COMMENT',
    });
    return 'COMMENT';
  }
}

export default createReview;
