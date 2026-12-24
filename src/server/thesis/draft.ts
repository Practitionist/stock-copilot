import 'server-only';
import { z } from 'zod';
import { claimInputSchema, METRIC_BY_KEY, thesisInputSchema, type InstrumentRef, type ThesisInput } from '@/contracts';
import { defaultDeps } from '@/server/ai/deps';
import { THESIS_DRAFT } from '@/server/ai/prompts';
import { parseScreenByRules } from '@/server/ai/screen/rules';
import { runTask } from '@/server/ai/task';
import { METRIC_GUIDE } from '@/server/ai/tools/market-tools';
import { extractNumbers, findAdvisoryLanguage, normaliseText } from '@/server/ai/validation/grounding';
import { AppError } from '@/server/lib/errors';
import type { CheckOptions } from './recheck';

export const draftRequestSchema = z.object({ instrumentId: z.string().max(40), text: z.string().trim().min(10).max(3000) });
/** `method` tells the screen what to say: RULES means the user's sentences were split up, nothing was written for them. */
export interface ThesisDraftResult { draft: ThesisInput; method: 'AI' | 'RULES'; notes: string[] }

const draftSchema = z.object({
  title: z.string().max(120), summary: z.string().max(1500),
  claims: z.array(z.object({ kind: z.enum(['METRIC', 'TEXT']), text: z.string().max(300), metricKey: z.string().nullable(), operator: z.enum(['GTE', 'LTE', 'GT', 'LT']).nullable(), threshold: z.number().nullable(), periodType: z.enum(['ANNUAL', 'QUARTER']).nullable() })).min(1).max(8),
});
type Claim = ThesisInput['claims'][number];

/** Works without AI: each sentence becomes a claim, measurable when the rules can read a number for a known metric. */
export function draftByRules({ id: instrumentId, name: companyName, country }: Pick<InstrumentRef, 'id' | 'name' | 'country'>, text: string): ThesisInput {
  const sentences = text.split(/(?<=[.!?])\s+|\n+|;\s*/).map((s) => s.replace(/^[-*•\d.)\s]+/, '').trim().replace(/[.!]+$/, '')).filter((s) => s.length >= 3);
  const claims: Claim[] = sentences.slice(0, 8).map((s): Claim => {
    const read = parseScreenByRules(s, country);
    // An amount in the other currency cannot be compared with this company's figures, and a "not" we could not place could turn the reason round.
    const filters = read.query.country === country && read.notUnderstood.length === 0 ? read.query.filters : [];
    const short = s.slice(0, 300);
    // A default such as "low debt means 0.5" suits a screen, but a thesis may only hold numbers the user wrote.
    const typed = filters.length === 1 && extractNumbers(normaliseText(s)).some((n) => Math.abs(Math.abs(n.value) - Math.abs(filters[0].value)) < 1e-6 * Math.max(1, Math.abs(n.value)));
    if (!typed) return { kind: 'TEXT', text: short };
    const [f] = filters;
    return { kind: 'METRIC', text: short, metricKey: f.metricKey, operator: f.operator, threshold: f.value, periodType: /\bquarter/i.test(s) ? 'QUARTER' : 'ANNUAL' };
  });
  return thesisInputSchema.parse({ instrumentId, title: `Why I hold ${companyName}`.slice(0, 120), summary: text.slice(0, 1500), claims: claims.length ? claims : [{ kind: 'TEXT', text: text.slice(0, 300) }] });
}

/** Returns a draft for the user to confirm. Nothing is written to the database here. */
export async function draftThesis(input: { userId: string; instrumentId: string; text: string; signal?: AbortSignal }, options: CheckOptions = {}): Promise<ThesisDraftResult> {
  const deps = options.deps ?? defaultDeps();
  const instrument = await deps.market.getInstrument(input.instrumentId);
  if (!instrument) throw new AppError('NOT_FOUND', 'We could not find that company.');
  const byRules = (note: string): ThesisDraftResult => ({ draft: draftByRules(instrument, input.text), method: 'RULES', notes: [note] });
  const result = await runTask({
    kind: 'THESIS_DRAFT', purpose: 'thesis.draft', prompt: THESIS_DRAFT, output: draftSchema, runtime: deps.runtime, userId: input.userId, instrumentId: instrument.id, signal: input.signal, configured: options.configured,
    message: `Company: ${instrument.name}\nMetrics: ${METRIC_GUIDE}\nPercent metrics use 20 for 20%. Amounts are in full units.\n\nThe reader's words:\n${input.text}`, auditInput: { instrumentId: instrument.id, length: input.text.length },
  });
  if (!result.ok) return byRules('We split your words into reasons without AI. Please check each one.');

  const typed = extractNumbers(normaliseText(input.text)).map((n) => Math.abs(n.value));
  const notes: string[] = [];
  const claims = result.output.claims.flatMap((c): Claim[] => {
    if (findAdvisoryLanguage(c.text).length) return [];
    // Numbers the user never wrote are dropped, whether they sit in the threshold or in the sentence.
    const invented = extractNumbers(c.text).some((n) => n.context === 'value' && !typed.some((t) => Math.abs(t - Math.abs(n.value)) < 1e-6 * Math.max(1, t)));
    if (invented) { notes.push('We left out a reason that contained a number you did not write.'); return []; }
    if (c.kind === 'METRIC') {
      const metric = claimInputSchema.safeParse(c);
      const ownNumber = c.threshold !== null && typed.some((t) => Math.abs(t - Math.abs(c.threshold!)) < 1e-6 * Math.max(1, t));
      const applies = c.metricKey !== null && (METRIC_BY_KEY.get(c.metricKey)?.appliesTo as readonly string[] | undefined)?.includes(instrument.entityType);
      if (metric.success && ownNumber && applies) return [metric.data];
      notes.push(`“${c.text.slice(0, 80)}” has no number we can track, so we will look for it in filings.`);
    }
    const text = claimInputSchema.safeParse({ kind: 'TEXT', text: c.text });
    return text.success ? [text.data] : [];
  });
  const safe = (s: string) => findAdvisoryLanguage(s).length === 0 && extractNumbers(s).every((n) => n.context !== 'value' || typed.includes(Math.abs(n.value)));
  const draft = thesisInputSchema.safeParse({ instrumentId: instrument.id, title: safe(result.output.title) ? result.output.title : `Why I hold ${instrument.name}`.slice(0, 120), summary: safe(result.output.summary) ? result.output.summary : input.text.slice(0, 1500), claims });
  if (!draft.success) return byRules('The AI draft was not usable, so we split your words into reasons instead. Please check each one.');
  return { draft: draft.data, method: 'AI', notes: [...new Set(notes)] };
}
