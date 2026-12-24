import type { PlanView } from '../../contracts/index.ts';
import { BOARD_LIMITS } from '../../contracts/board.ts';
import { formatNumber } from '../../lib/format.ts';
import { plural } from '../../lib/plural.ts';

/** Everyone starts with this many full reports, once, on the free plan. The ledger issues it. */
export const FREE_DEEP_TRIAL = 1;
type Plan = Pick<PlanView, 'id' | 'quickPerMonth' | 'deepPerMonth' | 'thesisLimit'> & { features?: unknown };

export interface PlanLimit { label: string; value: string; /** The same fact as a sentence of its own, for a list. */ line: string }
/**
 * What a plan includes, worked out from the limits that are enforced. The pricing page and the billing page both
 * show this, so neither can promise something else. A plan that is not on sale is marked as a whole, never line by line.
 */
export function planLimits(plan: Plan): PlanLimit[] {
  const deep = plan.deepPerMonth > 0 ? { value: `${formatNumber(plan.deepPerMonth)} a month`, line: `${plural(plan.deepPerMonth, 'full report')} a month` }
    : plan.id === 'free' ? { value: `${FREE_DEEP_TRIAL} to try`, line: `${plural(FREE_DEEP_TRIAL, 'full report')} to try` } : { value: 'Not included', line: 'No full reports' };
  return [
    { label: 'Questions', value: `${formatNumber(plan.quickPerMonth)} a month`, line: `${plural(plan.quickPerMonth, 'question')} a month` },
    { label: 'Full reports', ...deep },
    { label: 'Boards', value: `Up to ${formatNumber(BOARD_LIMITS.perPerson)}`, line: `Up to ${formatNumber(BOARD_LIMITS.perPerson)} saved boards` },
    { label: 'Your own annual reports', value: 'Included', line: 'Charts from annual reports you add' },
  ];
}
/** The plan's own wording, without lines that repeat a limit: those went out of step when a limit was changed. */
export function planExtras(features: unknown): string[] {
  const lines = Array.isArray(features) ? features.filter((f): f is string => typeof f === 'string') : [];
  return lines.filter((f) => !/\b(quick answers?|questions?|full reports?|(tracked|active) thes[ei]s)\b/i.test(f));
}
/** Small print of a plan. The thesis limit is enforced, so it is said, but it is not what anyone pays for. */
export const alsoIncluded = (plan: Pick<Plan, 'thesisLimit' | 'features'>): string[] => [...planExtras(plan.features), ...(plan.thesisLimit > 0 ? [`Written reasons for ${plural(plan.thesisLimit, 'company', 'companies')}, checked against new results`] : [])];
