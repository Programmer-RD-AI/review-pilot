import type { REVIEW_EVENTS, REVIEW_LEVELS } from './constants.js';

export type ReviewLevel = (typeof REVIEW_LEVELS)[number];
export type ReviewEventType = (typeof REVIEW_EVENTS)[number];

export type ReviewComment = {
  path: string;
  line: number;
  body: string;
};

export type ReviewComments = {
  summary: string;
  event: ReviewEventType;
  comments: ReviewComment[];
};

export type Config = {
  token: string;
  customInstructions: string | undefined;
  apiKey: string | undefined;
  model: string;
  opencodeVersion: string;
  level: ReviewLevel;
  maxChanges: number;
};

export type FileChange = {
  fileName: string;
  status: string;
  additions: number;
  deletions: number;
  changes: number;
  annotatedDiff: string;
  context: string;
};

export type FileChangesResult = {
  files: FileChange[];
  validLinesByFile: Map<string, Set<number>>;
};

export type CustomContext = {
  prNodeId: string;
  prTitle: string;
  prDescription: string;
  headSha: string;
  repoOwner: string;
  repo: string;
  prNumber: number;
};

export type PRInteractions = {
  issueComments: Array<{ author: string; body: string }>;
  reviewComments: Array<{ author: string; path: string; line: number | null; body: string }>;
  reviews: Array<{ author: string; state: string; body: string }>;
};
