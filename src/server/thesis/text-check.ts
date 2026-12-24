import 'server-only';
import { z } from 'zod';
import type { Citation, ClaimStatus, InstrumentRef, Passage } from '@/contracts';
import { EvidenceLedger } from '@/server/ai/evidence/ledger';
import { THESIS_CHECK } from '@/server/ai/prompts';
import { runTask } from '@/server/ai/task';
import type { AiDeps } from '@/server/ai/types';
import { checkText, quoteIsVerbatim } from '@/server/ai/validation/answer';

export const verdictSchema = z.object({
  verdict: z.enum(['SUPPORTS', 'WEAKENS', 'CONTRADICTS', 'NOT_ADDRESSED']),
  quotes: z.array(z.object({ passageId: z.string().max(8), quote: z.string().min(8).max(600) })).max(3),
  explanation: z.string().max(400),
});
const RESULT = { SUPPORTS: 'HOLDS', WEAKENS: 'WEAKENING', CONTRADICTS: 'BROKEN' } as const;
const PLAIN = { HOLDS: 'The filing agrees with this reason. See the quote.', WEAKENING: 'The filing gives a reason to doubt this. See the quote.', BROKEN: 'The filing says the opposite of this. See the quote.' } as const;

export interface TextCheckResult { result: Exclude<ClaimStatus, 'UNCHECKED'>; explanation: string; evidence: Citation[]; runId: string | null }
const noData = (explanation: string, runId: string | null = null): TextCheckResult => ({ result: 'NO_DATA', explanation, evidence: [], runId });

export const needsAi = (why: string): TextCheckResult => noData(`This reason needs an AI read of the filing. ${why}`);

/** Reads filing passages for one written claim. A verdict without a quote we can find word for word counts for nothing. */
export async function checkTextClaim(input: { userId: string; instrument: InstrumentRef; claim: string; passages: readonly Passage[]; configured?: boolean }, deps: AiDeps): Promise<TextCheckResult> {
  const ledger = new EvidenceLedger();
  const blocks = input.passages.flatMap((p) => ledger.addPassage(p) ?? []).map(ledger.passageBlock);
  if (!blocks.length) return noData('No filing text we have mentions this yet.');
  const result = await runTask({
    kind: 'THESIS_REVIEW', purpose: 'thesis.check', prompt: THESIS_CHECK, output: verdictSchema, runtime: deps.runtime, userId: input.userId, instrumentId: input.instrument.id, configured: input.configured,
    message: `Company: ${input.instrument.name}\nClaim: ${input.claim}\n\n${blocks.join('\n')}`, auditInput: { passages: input.passages.map((p) => p.chunkId) },
  });
  if (!result.ok) return (result.reason === 'failed' ? noData('We could not read the filing this time. We will try again with the next one.') : needsAi(result.text));
  const { verdict, quotes, explanation } = result.output;
  if (verdict === 'NOT_ADDRESSED') return noData('The latest filing does not say anything clear about this.', result.runId);
  const proven = quotes.flatMap((q) => { const p = ledger.passages.get(q.passageId); return p && quoteIsVerbatim(q.quote, p.text) ? [q] : []; });
  if (!proven.length) return noData('We could not confirm what the filing says about this.', result.runId);
  const ids = proven.map((q) => q.passageId);
  const outcome = RESULT[verdict];
  const safe = checkText({ where: '', text: explanation, citationIds: ids, requireCitation: true }, ledger).length === 0;
  return { result: outcome, explanation: safe ? explanation : PLAIN[outcome], evidence: ledger.citations(proven.map((q) => ({ text: `"${q.quote}"`, citationIds: [q.passageId] }))), runId: result.runId };
}
