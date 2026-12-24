import 'server-only';
import { z } from 'zod';
import { screenFilterSchema, type ParsedScreen, type ScreenQuery } from '@/contracts';
import { METRIC_BY_KEY } from '@/contracts/metrics';
import { defaultDeps } from '../deps';
import { SCREEN_PARSE } from '../prompts';
import { runTask } from '../task';
import { METRIC_GUIDE } from '../tools/market-tools';
import type { AiDeps } from '../types';
import { extractNumbers, normaliseText } from '../validation/grounding';
import { describeFilter, isNegated, parseScreenByRules } from './rules';

const aiSchema = z.object({ filters: z.array(z.object({ metricKey: z.string(), operator: z.enum(['GTE', 'LTE', 'GT', 'LT']), value: z.number() })).max(8), notUnderstood: z.array(z.string().max(200)).max(8) });

const MONEY_PROBLEM = /: (?:one screen can use amounts|say ₹ or \$|this amount is in)/;
/** Rules first. AI sees only what the rules could not read, and may only use numbers the user typed. */
export async function parseScreen(input: { userId: string; text: string; /** The market already chosen in the form. */ market?: ScreenQuery['country']; signal?: AbortSignal }, deps?: AiDeps, configured?: boolean): Promise<ParsedScreen> {
  const parsed = parseScreenByRules(input.text, input.market);
  // A negation the rules could not place stays with the person, and so does an amount without a currency. A model that misses the "not" would search for the opposite.
  const open = parsed.notUnderstood.filter((t) => !isNegated(t.split(': ')[0]) && !MONEY_PROBLEM.test(t));
  const numbers = extractNumbers(normaliseText(open.join('. ')));
  // With no number in what is left, there is nothing a filter could be built from.
  if (!open.length || !numbers.length) return parsed;
  const result = await runTask({
    kind: 'SCREEN_PARSE', purpose: 'screen.parse', prompt: SCREEN_PARSE, output: aiSchema, runtime: (deps ?? defaultDeps()).runtime, userId: input.userId, signal: input.signal, configured,
    message: `Metrics: ${METRIC_GUIDE}\nPercent metrics use 20 for 20%. Amounts are in full units, so 500 crore is 5000000000.\n\nCould not read:\n${open.map((t) => `- ${t}`).join('\n')}`,
    auditInput: { parts: open.length },
  });
  if (!result.ok) return parsed;
  const { country } = parsed.query;
  const currency = country === 'ALL' ? null : country === 'IN' ? 'INR' : 'USD';
  const typed = numbers.map((n) => Math.abs(n.value));
  const accepted = result.output.filters.flatMap((f) => { const ok = screenFilterSchema.safeParse(f); return ok.success && typed.some((v) => Math.abs(v - Math.abs(f.value)) < 1e-9 * Math.max(1, v)) ? [ok.data] : []; })
    .filter((f) => currency || f.value === 0 || METRIC_BY_KEY.get(f.metricKey)?.unit !== 'currency')
    .filter((f) => !parsed.query.filters.some((g) => g.metricKey === f.metricKey && g.operator === f.operator)).slice(0, 12 - parsed.query.filters.length);
  if (!accepted.length) return parsed;
  return {
    query: { ...parsed.query, filters: [...parsed.query.filters, ...accepted] },
    understood: [...parsed.understood, ...accepted.map((f) => `${describeFilter(f, currency)} (read by AI, please check)`)],
    // If the model does not say what it skipped, keep every part it did not account for.
    notUnderstood: [...parsed.notUnderstood.filter((t) => !open.includes(t)), ...(result.output.notUnderstood.length ? result.output.notUnderstood : accepted.length >= open.length ? [] : open)],
  };
}
