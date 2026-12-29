import * as core from '@actions/core';
import {
  DEFAULT_MAX_CHANGES,
  DEFAULT_MODEL,
  DEFAULT_OPENCODE_CLI_VERSION,
  DEFAULT_REVIEW_LEVEL,
  REVIEW_LEVELS,
  UNBOUNDED_MAX_CHANGES,
} from './constants.js';
import type { Config, ReviewLevel } from './types.js';
import { resolveCustomInstructions } from './utils.js';

function parseReviewLevel(raw: string): ReviewLevel {
  const normalized = (raw.trim() || DEFAULT_REVIEW_LEVEL).toUpperCase();
  if ((REVIEW_LEVELS as readonly string[]).includes(normalized)) {
    return normalized as ReviewLevel;
  }
  throw new Error(
    `Invalid review level "${raw}". Expected one of: ${REVIEW_LEVELS.join(', ')}.`,
  );
}

function parseMaxChanges(raw: string): number {
  const trimmed = raw.trim();
  if (!trimmed) {
    return DEFAULT_MAX_CHANGES;
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(parsed) || (parsed !== UNBOUNDED_MAX_CHANGES && parsed <= 0)) {
    throw new Error(
      `Invalid maxChanges "${raw}". Expected a positive integer or ${UNBOUNDED_MAX_CHANGES} for no limit.`,
    );
  }
  return parsed;
}

export async function getConfig(): Promise<Config> {
  const token = core.getInput('token', { required: true });
  const customInstructionsUri = core.getInput('customInstructionUri');
  const customInstructions = await resolveCustomInstructions(customInstructionsUri);

  const apiKeyInput = core.getInput('apiKey').trim();
  const apiKey = apiKeyInput || process.env['OPENCODE_API_KEY']?.trim() || undefined;
  const model = core.getInput('model').trim() || DEFAULT_MODEL;
  const opencodeVersion =
    core.getInput('opencodeVersion').trim() || DEFAULT_OPENCODE_CLI_VERSION;
  const level = parseReviewLevel(core.getInput('level'));
  const maxChanges = parseMaxChanges(core.getInput('maxChanges'));

  return {
    token,
    customInstructions,
    apiKey,
    model,
    opencodeVersion,
    level,
    maxChanges,
  };
}
