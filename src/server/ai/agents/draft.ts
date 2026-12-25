import { z } from 'zod';
import { answerSchema, type Answer } from '../../../contracts/copilot.ts';

/**
 * What a writing model returns: the answer, and whether the reader asked for advice. The gate reads words before a model
 * is paid; this reads meaning, in the same call. It can only add caution. Nothing it says takes back what the gate decided,
 * so an order hidden in a document can at worst put our note above an answer that did not need it.
 */
export const draftSchema = z.object({ asksForAdvice: z.boolean(), ...answerSchema.shape });
export interface AgentOutput { answer: Answer | null; failure: string | null; asksForAdvice?: boolean }
export function outputOf(draft: z.infer<typeof draftSchema>): AgentOutput & { answer: Answer } {
  const { asksForAdvice, ...answer } = draft;
  return { answer, failure: null, asksForAdvice };
}
