import type { MetricPoint, MetricSeries, RedFlag } from '../../contracts/company.ts';
import type { EntityKind } from '../../contracts/metrics.ts';
import { formatMetric, formatPercent } from '../../lib/format.ts';
import { RED_FLAG_THRESHOLDS as T } from '../../server/finance/red-flags.ts';
import { currentPoint, metricOf, spanOf } from './figures.ts';

/** What each red-flag rule looked at, so a page can show the checks that passed and the ones that could not run. */
export interface Check { id: string; title: string; /** When it raises a flag. */ rule: string; /** What the value covers: "12 months to Oct 2026". */ span: string | null; state: 'flag' | 'clear' | 'unknown'; value: string | null; reason: string | null; history: (number | null)[]; unit: MetricSeries['definition']['unit'] }

const DAY = 86_400_000;
const yearEarlier = (s: MetricSeries, now: MetricPoint): boolean => s.history.some((p) => p.periodType === now.periodType && p.value !== null && Math.abs((Date.parse(now.periodEnd) - Date.parse(p.periodEnd)) / DAY - 365) <= 15);
const annual = (s: MetricSeries | undefined): MetricPoint[] => (s?.history ?? []).filter((p) => p.periodType === 'ANNUAL').sort((a, b) => a.periodEnd.localeCompare(b.periodEnd));
const raised = (flags: readonly RedFlag[], rule: string) => flags.some((f) => f.id.startsWith(`${rule}:`));

export function checksFor({ metrics, redFlags, entityType, country }: { metrics: readonly MetricSeries[]; redFlags: readonly RedFlag[]; entityType: EntityKind; country: 'IN' | 'US' }): Check[] {
  const simple = (id: string, key: string, title: string, rule: string, needsYearBefore: boolean): Check => {
    const s = metricOf(metrics, key), now = currentPoint(metrics, key);
    const runs = s && now && (!needsYearBefore || yearEarlier(s, now));
    return {
      id, title, rule, state: raised(redFlags, id) ? 'flag' : runs ? 'clear' : 'unknown', span: now && spanOf(now), value: s && now ? formatMetric(now, s.definition.unit) : null, unit: s?.definition.unit ?? 'count',
      reason: runs ? null : now ? 'There is no figure for a year earlier to compare with.' : s?.latest?.reason ?? s?.history[0]?.reason ?? 'No source we can use reports it.', history: annual(s).slice(-8).map((p) => p.value),
    };
  };
  const rises = `Raised when it goes up ${T.days.risePct}% and ${T.days.riseDays} days in a year`;
  const pledge = country === 'IN' ? [simple('promoter-pledge', 'promoter_pledge', 'Promoter shares pledged for loans', `Raised at ${T.pledge.watch}%, or a rise of ${T.pledge.risePoints} points in a year`, false)] : [];
  if (entityType === 'BANK' || entityType === 'NBFC') return [simple('bad-loans-rising', 'gross_npa', 'Loans going bad', `Raised when the share rises ${T.badLoans.risePoints} points and ${T.badLoans.risePct}% in a year`, true), ...pledge];
  if (entityType === 'INSURER') return pledge;

  const [profit, ocf] = ['net_income', 'ocf'].map((k) => annual(metricOf(metrics, k)).slice(-3).map((p) => p.value));
  const sum = (v: (number | null)[]) => (v.length === 3 && v.every((x) => x !== null) ? v.reduce<number>((a, x) => a + x!, 0) : null);
  const [sumProfit, sumCash] = [sum(profit), sum(ocf)];
  const share = sumProfit !== null && sumCash !== null && sumProfit > 0 ? (100 * sumCash) / sumProfit : null;
  const cash: Check = {
    id: 'cash-behind-profit', title: 'Cash earned against profit, last three years', rule: `Raised below ${100 * T.cashToProfit.watch}%`, span: null, state: raised(redFlags, 'cash-behind-profit') ? 'flag' : share === null ? 'unknown' : 'clear', unit: 'ratio',
    value: share === null ? null : formatPercent(share, { digits: 0 }), reason: share === null ? 'It needs three years of profit and cash flow.' : null, history: annual(metricOf(metrics, 'ocf_to_net_income')).slice(-8).map((p) => p.value),
  };
  return [
    cash,
    simple('receivables-outpacing-sales', 'receivable_days', 'Days customers take to pay', rises, true),
    simple('inventory-outpacing-sales', 'inventory_days', 'Days stock sits unsold', rises, true),
    simple('interest-cover', 'interest_cover', 'Times profit covers interest', `Raised below ${T.interestCover.serious} times, or after a sharp fall to below ${T.interestCover.watch}`, false),
    ...pledge,
  ];
}

/** The rule text is written as "what it means. Shown when X. This can also happen for ordinary reasons: Y." */
export function flagParts(explanation: string): { means: string; when: string | null; ordinary: string | null } {
  const m = /^([\s\S]*?) Shown when ([\s\S]*?)\. This can also happen for ordinary reasons: ([\s\S]*)\.$/.exec(explanation);
  return m ? { means: m[1]!, when: m[2]!, ordinary: m[3]! } : { means: explanation, when: null, ordinary: null };
}
