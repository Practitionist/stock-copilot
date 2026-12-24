import type { RedFlag } from '../../contracts/company.ts';
import type { EntityKind } from '../../contracts/metrics.ts';
import type { ComputedMetric, FinancePeriod } from '../../contracts/services.ts';
import { ALTMAN_ZONES } from './core/altman.ts';
import { BENEISH_THRESHOLD } from './core/beneish.ts';
import { isNumber, show, sumMoney } from './decimal.ts';
import { DATE_TOLERANCE_DAYS, daysBetween, shiftMonths, toTime } from './periods.ts';

export const RED_FLAG_THRESHOLDS = {
  /** Three-year cash from operations below this share of three-year profit. */
  cashToProfit: { watch: 0.7, serious: 0.4 },
  /** Rise in receivable or inventory days: both the percentage and the number of days must be reached. */
  days: { risePct: 20, riseDays: 5 },
  beneish: BENEISH_THRESHOLD,
  altmanDistress: ALTMAN_ZONES['z-double-prime'].distress,
  interestCover: { serious: 1.5, watch: 4, fallPct: 30 },
  /** Percentage of the promoter holding, and percentage points gained within a year. */
  pledge: { watch: 25, serious: 50, risePoints: 5 },
  /** Percentage points and relative rise in gross bad loans over a year. */
  badLoans: { risePoints: 0.5, risePct: 15, seriousPoints: 2 },
  /** Change in an already reported figure that counts as a restatement. */
  restatementPct: 1,
} as const;

/** Readings older than this against the newest metric are history, not a current flag. */
const CURRENT_WITHIN_DAYS = 380;
const T = RED_FLAG_THRESHOLDS;

interface Reading { value: number; time: number; periodEnd: string; periodType: ComputedMetric['periodType'] }

class Readings {
  private readonly byKey = new Map<string, Reading[]>();
  private readonly newest: number;

  constructor(metrics: readonly ComputedMetric[]) {
    for (const m of metrics) {
      const time = toTime(m.periodEnd);
      if (m.status !== 'OK' || !isNumber(m.value) || !Number.isFinite(time)) continue;
      const list = this.byKey.get(m.key) ?? [];
      list.push({ value: m.value, time, periodEnd: m.periodEnd, periodType: m.periodType });
      this.byKey.set(m.key, list);
    }
    for (const list of this.byKey.values()) list.sort((a, b) => a.time - b.time || a.periodType.localeCompare(b.periodType));
    this.newest = metrics.reduce((max, m) => Math.max(max, toTime(m.periodEnd) || -Infinity), -Infinity);
  }

  all(key: string): readonly Reading[] { return this.byKey.get(key) ?? []; }

  /** Newest current reading; the annual one when a quarter ends on the same day. */
  latest(key: string, periodType?: Reading['periodType']): Reading | null {
    const list = this.all(key).filter((r) => !periodType || r.periodType === periodType);
    const last = list.at(-1);
    if (!last || daysBetween(last.time, this.newest) > CURRENT_WITHIN_DAYS) return null;
    return list.find((r) => r.time === last.time && r.periodType === 'ANNUAL') ?? last;
  }

  yearsBefore(key: string, from: Reading, years: number): Reading | null {
    const target = shiftMonths(from.time, -12 * years);
    return this.all(key).find((r) => r.periodType === from.periodType && Math.abs(daysBetween(r.time, target)) <= DATE_TOLERANCE_DAYS) ?? null;
  }
}

const flag = (rule: string, severity: RedFlag['severity'], at: Reading, metricKeys: string[], title: string, means: string, threshold: string, innocent: string): RedFlag => ({
  id: `${rule}:${at.periodType}:${at.periodEnd.slice(0, 10)}`, severity, title, metricKeys, periodEnd: at.periodEnd,
  explanation: `${means} Shown when ${threshold}. This can also happen for ordinary reasons: ${innocent}.`,
});

type Rule = (r: Readings) => RedFlag | null;

const cashBehindProfit: Rule = (r) => {
  const now = r.latest('net_income', 'ANNUAL');
  if (!now) return null;
  const sumOf = (key: string): number | null => {
    const years = [0, 1, 2].map((n) => r.yearsBefore(key, now, n));
    return years.every((y) => y !== null) ? sumMoney(years.map((y) => y.value)) : null;
  };
  const [profit, cash] = [sumOf('net_income'), sumOf('ocf')];
  if (profit === null || cash === null || profit <= 0) return null;
  const share = cash / profit;
  if (share >= T.cashToProfit.watch) return null;
  const amount = cash < 0 ? 'more cash left the business than came in from operations' : `cash from operations was ${show(100 * share, 0)}% of reported profit`;
  return flag('cash-behind-profit', share < T.cashToProfit.serious ? 'SERIOUS' : 'WATCH', now, ['ocf', 'net_income', 'ocf_to_net_income'],
    'Cash has lagged profit for three years',
    `Over the last three years, ${amount}. Profit is an accounting figure; over several years most of it normally turns into cash.`,
    `three-year cash is below ${100 * T.cashToProfit.watch}% of three-year profit`,
    'fast growth that ties up money in stock and customer credit, long project cycles, or a large one-off gain in profit');
};

const daysRule = (rule: string, key: string, title: string, means: string, innocent: string): Rule => (r) => {
  const now = r.latest(key);
  const before = now && r.yearsBefore(key, now, 1);
  if (!now || !before || before.value <= 0) return null;
  const riseDays = now.value - before.value;
  const risePct = (100 * riseDays) / before.value;
  if (riseDays < T.days.riseDays || risePct < T.days.risePct) return null;
  return flag(rule, 'WATCH', now, [key], title,
    `${means} The figure went from ${show(before.value, 0)} to ${show(now.value, 0)} days in a year.`,
    `the figure rises by at least ${T.days.risePct}% and ${T.days.riseDays} days in a year`, innocent);
};

const beneish: Rule = (r) => {
  const now = r.latest('beneish_m');
  if (!now || now.value <= T.beneish) return null;
  return flag('beneish-above-cutoff', 'WATCH', now, ['beneish_m'], 'Beneish M-Score is above its cut-off',
    `The score is ${show(now.value, 2)}. It compares eight accounting patterns with those of past companies that misstated results. It is a statistical screen and not evidence about this company.`,
    `the score is above ${T.beneish}`, 'rapid sales growth, an acquisition, or a change in business mix can all lift the score');
};

const altman: Rule = (r) => {
  const now = r.latest('altman_z');
  if (!now || now.value >= T.altmanDistress) return null;
  return flag('altman-low', 'WATCH', now, ['altman_z'], 'Altman Z is in its lowest zone',
    `The score is ${show(now.value, 2)}. In past studies, companies in this zone ran into financial trouble more often than others.`,
    `the score is below ${T.altmanDistress}`, 'young companies with early losses, or businesses that collect cash before paying suppliers, can score low while sound');
};

const interestCover: Rule = (r) => {
  const now = r.latest('interest_cover');
  if (!now) return null;
  const before = r.yearsBefore('interest_cover', now, 1);
  const fell = before !== null && before.value > 0 && (100 * (before.value - now.value)) / before.value >= T.interestCover.fallPct;
  const low = now.value < T.interestCover.serious;
  if (!low && !(fell && now.value < T.interestCover.watch)) return null;
  const change = before ? `, from ${show(before.value)} times a year earlier` : '';
  return flag('interest-cover', low ? 'SERIOUS' : 'WATCH', now, ['interest_cover'], fell ? 'Interest cover has fallen' : 'Interest cover is low',
    `Operating profit covers interest ${show(now.value)} times${change}. A lower figure leaves less room if profit drops or rates rise.`,
    `cover is below ${T.interestCover.serious} times, or drops by ${T.interestCover.fallPct}% or more in a year to below ${T.interestCover.watch} times`,
    'borrowing for a new plant that is not yet earning, or a temporary dip in a cyclical industry');
};

const pledge: Rule = (r) => {
  const now = r.latest('promoter_pledge');
  if (!now) return null;
  const pastYear = r.all('promoter_pledge').filter((x) => x.time < now.time && daysBetween(x.time, now.time) <= 365 + DATE_TOLERANCE_DAYS);
  const lowest = pastYear.reduce<Reading | null>((min, x) => (min === null || x.value < min.value ? x : min), null);
  const rose = lowest !== null && now.value - lowest.value >= T.pledge.risePoints;
  if (!rose && now.value < T.pledge.watch) return null;
  const change = rose ? `, up from ${show(lowest.value)}% within a year` : '';
  return flag('promoter-pledge', now.value >= T.pledge.serious ? 'SERIOUS' : 'WATCH', now, ['promoter_pledge'], rose ? 'Promoter share pledge has risen' : 'Promoter share pledge is high',
    `${show(now.value)}% of the promoter holding is pledged as loan security${change}. If the share price falls sharply, lenders may sell pledged shares.`,
    `the pledge is at least ${T.pledge.watch}% or rises by ${T.pledge.risePoints} points within a year`,
    'promoters may pledge shares to fund the business itself, or as extra security for an ordinary company loan');
};

const badLoans: Rule = (r) => {
  const now = r.latest('gross_npa');
  const before = now && r.yearsBefore('gross_npa', now, 1);
  if (!now || !before) return null;
  const points = now.value - before.value;
  if (points < T.badLoans.risePoints || points * 100 < T.badLoans.risePct * before.value) return null;
  return flag('bad-loans-rising', points >= T.badLoans.seriousPoints ? 'SERIOUS' : 'WATCH', now, ['gross_npa', 'net_npa', 'provision_coverage'], 'Bad loans have risen',
    `Gross bad loans went from ${show(before.value, 2)}% to ${show(now.value, 2)}% of loans in a year. More loans have stopped being repaid on time, which can mean higher provisions later.`,
    `the share rises by at least ${T.badLoans.risePoints} points and ${T.badLoans.risePct}% in a year`,
    'one large borrower, a merger with another lender, a change in classification rules, or a shrinking loan book can raise the share');
};

const GENERAL_RULES: readonly Rule[] = [
  cashBehindProfit,
  daysRule('receivables-outpacing-sales', 'receivable_days', 'Customer dues are growing faster than sales',
    'Customers are taking longer to pay, so more of the reported sales has not been collected.',
    'a shift to larger customers on longer credit, more export or government orders, or a big sale close to the period end'),
  daysRule('inventory-outpacing-sales', 'inventory_days', 'Stock is growing faster than sales',
    'Goods are sitting longer before being sold, which ties up cash and may lead to write-downs.',
    'stocking up before a launch or festival season, a new plant or store network, or buying raw material ahead of a price rise'),
  beneish, altman, interestCover, pledge,
];
const LENDER_RULES: readonly Rule[] = [badLoans, pledge];
const RULES: Readonly<Record<EntityKind, readonly Rule[]>> = { GENERAL: GENERAL_RULES, BANK: LENDER_RULES, NBFC: LENDER_RULES, INSURER: [pledge] };

const SEVERITY_ORDER = { SERIOUS: 0, WATCH: 1, INFO: 2 } as const;

export function detectRedFlags(metrics: ComputedMetric[], entityType: EntityKind): RedFlag[] {
  const readings = new Readings(metrics);
  return RULES[entityType].flatMap((rule) => rule(readings) ?? []).sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
}

const RESTATED_ITEMS = [
  ['revenue', 'revenue'], ['netIncome', 'net profit'], ['operatingCashFlow', 'cash from operations'], ['totalAssets', 'total assets'], ['shareholdersEquity', 'shareholders’ equity'],
] as const;

/**
 * Metrics keep one value per period, so a restatement is only visible in the statements themselves.
 * Pass every version of each period, oldest version first (computeMetrics uses the last one).
 */
export function detectRestatements(periods: readonly FinancePeriod[]): RedFlag[] {
  const versions = new Map<string, FinancePeriod[]>();
  for (const p of periods) {
    const key = [p.basis, p.periodType, p.periodEnd.slice(0, 10), p.currency].join('|');
    versions.set(key, [...(versions.get(key) ?? []), p]);
  }
  return [...versions.values()].flatMap((list) => {
    const [first, last] = [list[0], list[list.length - 1]];
    const changes = RESTATED_ITEMS.flatMap(([item, name]) => {
      const [a, b] = [first.items[item], last.items[item]];
      if (!isNumber(a) || !isNumber(b) || a === b) return [];
      const pct = a === 0 ? null : (100 * (b - a)) / Math.abs(a);
      return pct === null || Math.abs(pct) >= T.restatementPct ? [pct === null ? `${name} from zero` : `${name} by ${pct > 0 ? '+' : ''}${show(pct)}%`] : [];
    });
    if (changes.length === 0) return [];
    const at: Reading = { value: 0, time: toTime(last.periodEnd), periodEnd: last.periodEnd, periodType: last.periodType };
    return [flag(`restatement-${last.basis.toLowerCase()}`, 'INFO', at, [], 'Earlier figures were changed later',
      `A later filing changed figures already reported for this period: ${changes.join(', ')}. Comparisons made with the old figures no longer hold.`,
      `a main figure changes by at least ${T.restatementPct}%`,
      'a merger or demerger, a business being sold, or a new accounting standard requires past figures to be shown again')];
  });
}
