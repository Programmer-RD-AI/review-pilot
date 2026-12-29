import * as core from '@actions/core';
import * as github from '@actions/github';
import createReview from './api/pullRequestReview.js';
import { opencodeClient } from './clients/index.js';
import { getConfig } from './config.js';
import { getFileChanges, getPRInteractions } from './data.js';
import { filterValidComments } from './diff.js';
import { buildPrReviewPrompt } from './prompts/basePrompt.js';
import type { Config, CustomContext } from './types.js';
import { getGithubContext } from './utils.js';

async function run(): Promise<void> {
  try {
    const config: Config = await getConfig();
    const octokit = github.getOctokit(config.token);

    let context: CustomContext;
    try {
      context = getGithubContext();
    } catch (error) {
      core.setFailed((error as Error).message);
      return;
    }

    const [{ files, validLinesByFile }, interactions] = await Promise.all([
      getFileChanges(octokit, context, config),
      getPRInteractions(octokit, context),
    ]);

    if (files.length === 0) {
      core.info('No reviewable file changes found; skipping review.');
      return;
    }

    const prompt = buildPrReviewPrompt({
      prTitle: context.prTitle,
      prDescription: context.prDescription,
      level: config.level,
      customInstructions: config.customInstructions,
      files,
      interactions,
    });

    core.info(`Running OpenCode review with model "${config.model}" on ${files.length} file(s)...`);
    const review = await opencodeClient.generateReview({
      model: config.model,
      prompt,
      apiKey: config.apiKey,
      opencodeVersion: config.opencodeVersion,
    });

    const { valid: validComments, dropped } = filterValidComments(
      review.comments,
      validLinesByFile,
    );
    for (const item of dropped) {
      core.warning(`Dropped invalid inline comment (${item.reason}).`);
    }

    const shouldSubmitReview =
      validComments.length > 0 ||
      review.event === 'REQUEST_CHANGES' ||
      review.event === 'APPROVE';

    if (!shouldSubmitReview) {
      core.info(`Review complete (no inline comments): ${review.summary}`);
      return;
    }

    const submittedEvent = await createReview(
      octokit,
      context,
      review.summary,
      review.event,
      validComments,
    );
    core.info(
      `Submitted review (${submittedEvent}) with ${validComments.length} inline comment(s).`,
    );
  } catch (error: unknown) {
    core.setFailed(error instanceof Error ? error.message : String(error));
  }
}

void run();
