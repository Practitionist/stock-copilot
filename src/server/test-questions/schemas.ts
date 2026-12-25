import { z } from 'zod';
import { SAMPLE_QUESTION_KEYS } from '../samples/questions.ts';

export const testQuestionSchema = z.object({
  question: z.string().trim().min(3).max(2000), mustCover: z.string().trim().min(3).max(2000), instrumentId: z.string().min(1).max(40), lensId: z.string().max(64).optional(),
  /** The sample it started from. Kept in the change log, to show the right figures beside the question. */
  sample: z.enum(SAMPLE_QUESTION_KEYS).optional(),
});
/** `answeredAt` names the answer that was read, so a verdict cannot land on one that arrived meanwhile. */
export const judgeSchema = z.object({ answeredAt: z.iso.datetime(), verdict: z.enum(['GOOD', 'NEEDS_WORK']), note: z.string().trim().max(1000).optional() })
  .refine((v) => v.verdict === 'GOOD' || (v.note?.length ?? 0) >= 3, { path: ['note'], message: 'Say what needs work' });
export type Verdict = z.infer<typeof judgeSchema>['verdict'];
