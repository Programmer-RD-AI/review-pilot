import {
  extractJsonObject,
  generateReview,
  parseOpencodeEvents,
  resolveOpencodeBinary,
} from './opencode.js';

export const opencodeClient = {
  resolveOpencodeBinary,
  parseOpencodeEvents,
  extractJsonObject,
  generateReview,
};
