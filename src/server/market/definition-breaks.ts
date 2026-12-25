import { z } from 'zod';
import { LINE_ITEMS, type LineItem } from '../../contracts/metrics.ts';
import type { ComputedMetric } from '../../contracts/services.ts';
import type { DefinitionNote } from './providers/types';

/** Finds metrics that would compare figures a company reported under two different definitions. Pure. */
const noteSchema = z.object({ definition: z.object({ breaks: z.array(z.enum(LINE_ITEMS)), redefined: z.array(z.enum(LINE_ITEMS)) }) });
export function readDefinition(items: unknown): DefinitionNote {
  const parsed = noteSchema.safeParse(items);
  return parsed.success ? parsed.data.definition : { breaks: [], redefined: [] };
}

/** From `from` on, `item` has the newer definition. `label` is that period's name, such as "FY2024". */
export interface SeriesBreak { item: LineItem; periodType: 'ANNUAL' | 'QUARTER'; from: string; label: string }

/** Closing balances: averages and year-on-year scores read them at two dates. Every other item covers a period. */
export const BALANCES: ReadonlySet<string> = new Set<LineItem>([
  'receivables', 'inventory', 'currentAssets', 'ppeNet', 'securities', 'totalAssets', 'currentLiabilities', 'longTermDebt', 'totalDebt', 'totalLiabilities', 'retainedEarnings', 'shareholdersEquity', 'minorityInterest',
  'cashAndEquivalents', 'sharesOutstanding', 'averageEarningAssets', 'grossAdvances', 'grossNpaAmount', 'netNpaAmount', 'netAdvances', 'riskWeightedAssets', 'totalCapital', 'deposits', 'casaDeposits', 'borrowings',
]);
/** These set income items of one year against another. Elsewhere only the metric's own 12 months count. */
const COMPARES_YEARS: ReadonlySet<string> = new Set(['revenue_growth_yoy', 'profit_growth_yoy', 'revenue_cagr_3y', 'revenue_cagr_5y', 'profit_cagr_3y', 'beneish_m', 'piotroski_f']);
const OWN_YEAR_MS = 355 * 86_400_000;

export function definitionBreakFor(metric: ComputedMetric, breaks: readonly SeriesBreak[], endOf: ReadonlyMap<string, string>): { items: LineItem[]; since: string } | null {
  if (breaks.length === 0) return null;
  const ends = metric.inputs.statementIds.flatMap((id) => endOf.get(id) ?? []);
  const crossed = breaks.filter((b) => {
    if (b.periodType !== metric.periodType || !metric.inputs.items.includes(b.item)) return false;
    const wholeSpan = BALANCES.has(b.item) || COMPARES_YEARS.has(metric.key);
    const used = wholeSpan ? ends : ends.filter((end) => Date.parse(metric.periodEnd) - Date.parse(end) < OWN_YEAR_MS);
    return used.some((end) => end < b.from) && used.some((end) => end >= b.from);
  });
  if (crossed.length === 0) return null;
  const newest = crossed.reduce((a, b) => (b.from > a.from ? b : a));
  return { items: [...new Set(crossed.map((b) => b.item))], since: newest.label };
}
