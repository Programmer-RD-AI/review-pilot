import { z } from 'zod';
import { REVIEW_EVENTS } from '../constants.js';

export const ReviewCommentSchema = z.object({
  path: z.string().min(1),
  line: z.number().int().positive(),
  body: z.string().min(1),
});

export const ReviewCommentsSchema = z.object({
  summary: z.string().min(1),
  event: z.enum(REVIEW_EVENTS),
  comments: z.array(ReviewCommentSchema),
});

export type ValidatedReviewComments = z.infer<typeof ReviewCommentsSchema>;
