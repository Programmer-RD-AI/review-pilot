export const DEFAULT_MODEL = 'opencode/big-pickle';
export const DEFAULT_OPENCODE_CLI_VERSION = '2.7.0';
export const DEFAULT_REVIEW_LEVEL = 'HIGH';
export const DEFAULT_MAX_CHANGES = 1000;
export const UNBOUNDED_MAX_CHANGES = -1;
export const MAX_FILE_CONTEXT_CHARS = 32_000;
export const OPENCODE_TIMEOUT_MS = 5 * 60 * 1000;
export const OPENCODE_INSTALL_TIMEOUT_MS = 2 * 60 * 1000;

export const REVIEW_LEVELS = ['LOW', 'MID', 'HIGH'] as const;
export const REVIEW_EVENTS = ['APPROVE', 'COMMENT', 'REQUEST_CHANGES'] as const;

export const SUPPORTED_CUSTOM_INSTRUCTIONS_FILE_TYPES: readonly string[] = [
  '.txt',
  '.json',
  '.csv',
  '.tsv',
  '.html',
  '.xml',
  '.md',
  '.yaml',
  '.yml',
  '.ini',
  '.conf',
  '.env',
  '.css',
  '.js',
  '.ts',
  '.tsx',
  '.py',
  '.go',
  '.rs',
  '.java',
  '.c',
  '.cpp',
  '.log',
];

export const EXCLUDED_DIRECTORIES: readonly string[] = [
  'dist',
  'build',
  'out',
  'target',
  'bin',
  'node_modules',
  '.next',
  '.nuxt',
  '__pycache__',
  'vendor',
  'generated',
  'coverage',
  '.nyc_output',
  'public/build',
  'static/build',
  'assets/build',
];

export const EXCLUDED_FILE_PATTERNS: readonly string[] = [
  '.min.js',
  '.min.css',
  '.bundle.js',
  '.bundle.css',
  '.compiled.js',
  '.compiled.css',
  '.chunk.js',
  '.worker.js',
  '.webworker.js',
  '.umd.js',
  '.amd.js',
  '.iife.js',
  '.d.ts.map',
  '.js.map',
  '.css.map',
  '.lock',
  'package-lock.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  '.pyc',
  '.pyo',
  '.class',
  '.jar',
  '.war',
  '.ear',
];
