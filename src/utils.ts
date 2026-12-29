import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import * as core from '@actions/core';
import * as github from '@actions/github';
import {
  EXCLUDED_DIRECTORIES,
  EXCLUDED_FILE_PATTERNS,
  SUPPORTED_CUSTOM_INSTRUCTIONS_FILE_TYPES,
} from './constants.js';
import type { CustomContext } from './types.js';

const FETCH_TIMEOUT_MS = 15_000;

export function shouldExcludeFile(filename: string): boolean {
  const normalizedPath = filename.toLowerCase();
  for (const excludedDir of EXCLUDED_DIRECTORIES) {
    const lowerDir = excludedDir.toLowerCase();
    if (normalizedPath.startsWith(`${lowerDir}/`) || normalizedPath.includes(`/${lowerDir}/`)) {
      return true;
    }
  }

  for (const pattern of EXCLUDED_FILE_PATTERNS) {
    const lowerPattern = pattern.toLowerCase();
    if (normalizedPath.endsWith(lowerPattern)) {
      return true;
    }
  }

  return false;
}

export function isAllowedFileType(filename: string): boolean {
  const lower = filename.toLowerCase();
  return SUPPORTED_CUSTOM_INSTRUCTIONS_FILE_TYPES.some((ext) => lower.endsWith(ext));
}

export async function fetchFile(url: string): Promise<string> {
  const response = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!response.ok) {
    throw new Error(`Failed to fetch custom instructions from "${url}": HTTP ${response.status}`);
  }
  return response.text();
}

export async function resolveCustomInstructions(rawValue: string): Promise<string | undefined> {
  const value = rawValue.trim();
  if (!value) {
    return undefined;
  }

  if (value.startsWith('http://') || value.startsWith('https://')) {
    const parsedUrl = new URL(value);
    if (!isAllowedFileType(parsedUrl.pathname)) {
      core.warning(
        `File "${value}" is not in the allowed list. Allowed extensions: ${SUPPORTED_CUSTOM_INSTRUCTIONS_FILE_TYPES.join(', ')}`,
      );
      return undefined;
    }
    return fetchFile(value);
  }

  if (existsSync(value)) {
    if (!isAllowedFileType(value)) {
      core.warning(
        `File "${value}" is not in the allowed list. Allowed extensions: ${SUPPORTED_CUSTOM_INSTRUCTIONS_FILE_TYPES.join(', ')}`,
      );
      return undefined;
    }
    return readFile(value, 'utf8');
  }

  return value;
}

export function getGithubContext(): CustomContext {
  const { context } = github;
  const pr = context.payload.pull_request as
    | {
        node_id?: string;
        title?: string;
        body?: string | null;
        number?: number;
        head?: { sha?: string };
      }
    | undefined;

  if (!pr || typeof pr.number !== 'number' || typeof pr.node_id !== 'string') {
    throw new Error('This action must run on pull_request events.');
  }

  const headSha = pr.head?.sha ?? context.sha;
  if (!headSha) {
    throw new Error('Unable to determine pull request head commit SHA.');
  }

  return {
    prNodeId: pr.node_id,
    prTitle: pr.title ?? '',
    prDescription: pr.body ?? '',
    headSha,
    repoOwner: context.repo.owner,
    repo: context.repo.repo,
    prNumber: pr.number,
  };
}

export function parseQueryParams(url: string | undefined): Record<string, string> {
  const queryString = url?.includes('?') ? (url.split('?')[1] ?? '') : '';
  const searchParams = new URLSearchParams(queryString);
  return Object.fromEntries(searchParams.entries());
}
