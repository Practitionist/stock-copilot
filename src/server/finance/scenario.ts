import type { StatementLines } from '../../contracts/services.ts';
import type { EntityKind, LineItem } from '../../contracts/metrics.ts';
import { ASSUMPTION_BY_KEY, assumptionsFor, SCENARIO_YEARS, scenarioModel, type AssumptionKey, type Assumptions, type ScenarioAssumption, type ScenarioMeasure, type ScenarioResult } from '../../contracts/scenario.ts';
import { formatMoney, formatNumber, formatPeriod } from '../../lib/format.ts';
import { Dec, isNumber, roundMoney } from './decimal.ts';
import { daysBetween, shiftMonths, toDate, toTime } from './periods.ts';

/**
 * What-if arithmetic. It starts from the last full year of accounts and applies one set of assumptions to every year ahead.
 *
 * Company: revenue grows; operating profit = revenue x operating margin; profit before tax adds interest and other income;
 * net profit takes off tax (a loss is not given tax back); free cash flow = net profit + depreciation - capital spending
 * - the extra money tied up in unpaid bills and stock.
 * Lender: loans grow; net interest income = margin x average loans; income adds fees; costs and bad loans come off, then tax.
 *
 * There is no share price, no value of the company and no opinion about which case is likely. Never add one.
 */
export const SCENARIO_VERSION = 'scenario@1';

export type ScenarioYear = Pick<StatementLines, 'periodEnd' | 'currency' | 'values' | 'breaks'>;
export interface ScenarioInput { entityType: EntityKind; /** Full years, in any order. */ years: readonly ScenarioYear[]; assumptions: Assumptions; ahead: number; /** Dates from which the accounts include another company. */ mergers?: readonly { on: string; name: string }[] }

const HISTORY = 4;
/** Years of 52 or 53 weeks end a few days earlier or later. */
const DATE_SLACK = 15;
/** Two decimals, which is what the screen shows. So the arithmetic can be repeated from what is on the screen. */
const pct = (part: number, whole: number): number => new Dec(part).div(whole).times(100).toDecimalPlaces(2).toNumber();
const share = (v: number): number => v / 100;

const NO_INSURERS = 'What-if scenarios are not supported for insurers yet.';

type Now = ScenarioAssumption['now'];
const reported = (value: number, how: string): Now => ({ value, origin: 'REPORTED', how, reason: null });
const absent = (reason: string, origin: Now['origin'] = 'REPORTED'): Now => ({ value: null, origin, how: '', reason });

type Mergers = NonNullable<ScenarioInput['mergers']>;
/** What stands between the newest year and the one `n` years before it, in words, or null. */
function breakWithin(years: readonly ScenarioYear[], n: number, item: LineItem, what: string, mergers: Mergers): string | null {
  const target = shiftMonths(toTime(years[0].periodEnd), -12 * n);
  // A balance is comparable once it includes the other company. Sales are only when the whole year does.
  const from = item === 'revenue' ? shiftMonths(target, -12) : target;
  const merger = mergers.find((m) => toTime(m.on) - from > DATE_SLACK * 86_400_000);
  if (merger) return merger.name;
  const at = years.findIndex((y) => Math.abs(daysBetween(toTime(y.periodEnd), target)) <= DATE_SLACK);
  return at > 0 && years.slice(0, at).some((y) => y.breaks.includes(item)) ? `the way it counts ${what} changed` : null;
}
/** The year that ended `n` years before the newest, when it is comparable for this line. */
function yearsBack(years: readonly ScenarioYear[], n: number, item: LineItem): number | null {
  const target = shiftMonths(toTime(years[0].periodEnd), -12 * n);
  const at = years.findIndex((y) => Math.abs(daysBetween(toTime(y.periodEnd), target)) <= DATE_SLACK);
  if (at < 0 || years[at].currency !== years[0].currency) return null;
  // A line that changed meaning on the way would show the change as growth.
  if (years.slice(0, at).some((y) => y.breaks.includes(item))) return null;
  return years[at].values[item];
}

/** Average growth of the last three years, or of as many as can be compared. */
function pastGrowth(years: readonly ScenarioYear[], item: LineItem, what: string, mergers: Mergers): Now {
  const latest = years[0].values[item];
  if (latest === null || latest <= 0) return absent(`The latest yearly accounts do not show its ${what}.`, 'WORKED_OUT');
  let since: string | null = null;
  for (const n of [3, 2, 1]) {
    const broken = breakWithin(years, n, item, what, mergers);
    if (broken) { since = broken; continue; }
    const start = yearsBack(years, n, item);
    if (start === null || start <= 0) continue;
    const value = new Dec(latest).div(start).pow(new Dec(1).div(n)).minus(1).times(100).toDecimalPlaces(2).toNumber();
    const money = (v: number) => formatMoney(v, years[0].currency === 'USD' ? 'USD' : 'INR', { compact: true });
    return { value, origin: 'WORKED_OUT', how: `${n === 1 ? `Growth in the last year` : `Average yearly growth over the last ${n} years`}, from ${money(start)} to ${money(latest)}${since ? `. Earlier years are left out, because growth across ${since.startsWith('the way') ? 'a change in the way it is counted' : since} is not like for like` : ''}`, reason: null, ...(since ? { since: `Growth is measured ${n === 1 ? 'over the last year only' : `over the last ${n} years only`}, since ${since}.` } : {}) };
  }
  if (since) return absent(`There is no full year since ${since} to measure growth from.`, 'WORKED_OUT');
  return absent(`We hold no earlier year that can be compared, so its past ${what} growth is not known.`, 'WORKED_OUT');
}

/** A figure outside the limits cannot be carried on. It is left empty with the reason, never moved to the limit. */
function within(key: AssumptionKey, now: Now): Now {
  const { min, max } = ASSUMPTION_BY_KEY.get(key)!;
  return now.value === null || (now.value >= min && now.value <= max) ? now : absent(`${formatNumber(now.value)}% is outside the range that can be carried on for years (${min}% to ${max}%). Type a figure of your own.`, now.origin);
}

type Base = Partial<Record<AssumptionKey, Now>>;
function taxRate({ values: v }: ScenarioYear): Now {
  if (v.taxExpense === null || v.pretaxIncome === null) return absent('The latest yearly accounts do not show its tax.');
  return v.pretaxIncome <= 0 ? absent('It made no profit before tax last year, so there is no tax rate to carry on.') : reported(pct(v.taxExpense, v.pretaxIncome), 'Tax as a share of profit before tax in the last year');
}

function companyBase(years: readonly ScenarioYear[], mergers: Mergers): Base {
  const { values: v } = years[0];
  const revenue = v.revenue!;
  const ofRevenue = (amount: number | null, what: string, how: string): Now => (amount === null ? absent(`The accounts we hold do not show ${what}.`) : reported(pct(amount, revenue), `${how} in the last year`));
  return {
    revenueGrowth: pastGrowth(years, 'revenue', 'revenue', mergers),
    operatingMargin: ofRevenue(v.ebit, 'its operating profit', 'Operating profit as a share of revenue'),
    taxRate: taxRate(years[0]),
    // Companies write spending with either sign.
    capex: ofRevenue(v.capex === null ? null : Math.abs(v.capex), 'what it spent on buildings, equipment and software', 'Share of revenue'),
    workingCapital: ofRevenue(v.receivables === null ? null : v.receivables + (v.inventory ?? 0), 'what its customers owe it', v.inventory === null ? 'Unpaid customer bills (it reports no stock)' : 'Unpaid customer bills and stock'),
    otherIncome: ofRevenue(v.pretaxIncome === null || v.ebit === null ? null : v.pretaxIncome - v.ebit, 'its profit before tax', 'Profit before tax less operating profit, as a share of revenue'),
    depreciation: ofRevenue(v.depreciation === null ? null : Math.abs(v.depreciation), 'its depreciation', 'Share of revenue'),
  };
}

/** Loans before money set aside for bad ones, when both years have it. Never one of each. */
function loansOf(years: readonly ScenarioYear[]): { item: 'grossAdvances' | 'netAdvances'; now: number; before: number } | null {
  for (const item of ['grossAdvances', 'netAdvances'] as const) {
    const now = years[0].values[item], before = yearsBack(years, 1, item);
    if (now !== null && before !== null && now > 0 && before > 0) return { item, now, before };
  }
  return null;
}
function lenderBase(years: readonly ScenarioYear[], mergers: Mergers): Base {
  const { values: v } = years[0];
  const loans = loansOf(years);
  const average = loans ? (loans.now + loans.before) / 2 : null;
  const ofLoans = (amount: number | null, what: string, how: string): Now => (amount === null ? absent(`The accounts we hold do not show ${what}.`) : average === null ? absent('We do not hold its loans for the last two years.') : reported(pct(amount, average), `${how} as a share of average loans in the last year`));
  const [income, interest] = [v.revenue!, v.netInterestIncome];
  return {
    loanGrowth: loans ? pastGrowth(years, loans.item, 'loans', mergers) : absent('We do not hold its loans for the last two years.', 'WORKED_OUT'),
    marginOnLoans: ofLoans(interest, 'its net interest income', 'Net interest income'),
    creditCost: ofLoans(v.provisions, 'what it set aside for bad loans', 'Money set aside for bad loans'),
    costToIncome: v.pretaxIncome === null || v.provisions === null ? absent('The accounts we hold do not show its running costs.') : reported(pct(income - v.provisions - v.pretaxIncome, income), 'Running costs as a share of income in the last year'),
    feeIncome: interest === null || interest <= 0 ? absent('The accounts we hold do not show its net interest income.') : reported(pct(income - interest, interest), 'Income other than interest, compared with net interest income in the last year'),
    taxRate: taxRate(years[0]),
  };
}

type Values = Partial<Record<AssumptionKey, number | null>>;
type Row = Partial<Record<ScenarioMeasure['key'], number | null>>;
/** Null as soon as one part is missing. A partial answer would look like a whole one. */
const given = (parts: readonly (number | null | undefined)[], work: (...n: number[]) => number): number | null => (parts.every(isNumber) ? work(...parts) : null);
const afterTax = (before: number | null, tax: number | null | undefined) => given([before, before !== null && before <= 0 ? 0 : tax], (b, t) => b * (1 - share(t)));
const finish = (r: Row): Row => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v === null || v === undefined ? null : k.endsWith('Margin') ? new Dec(v).toDecimalPlaces(4).toNumber() : roundMoney(v)]));

function companyAhead(year: ScenarioYear, a: Values, ahead: number): Row[] {
  const { values: v } = year;
  let revenue: number | null = v.revenue;
  let tied = given([v.receivables], (r) => r + (v.inventory ?? 0));
  return Array.from({ length: ahead }, () => {
    revenue = given([revenue, a.revenueGrowth], (r, g) => r * (1 + share(g)));
    const of = (key: AssumptionKey) => given([revenue, a[key]], (r, p) => r * share(p));
    const [operatingProfit, tiedNow] = [of('operatingMargin'), of('workingCapital')];
    const netProfit = afterTax(given([operatingProfit, of('otherIncome')], (p, o) => p + o), a.taxRate);
    const freeCashFlow = given([netProfit, of('depreciation'), of('capex'), tiedNow, tied], (n, d, c, now, before) => n + d - c - (now - before));
    tied = tiedNow;
    return finish({ revenue, operatingProfit, netProfit, freeCashFlow, operatingMargin: a.operatingMargin === undefined ? null : given([revenue, a.operatingMargin], (_, m) => m), netMargin: given([netProfit, revenue], (n, r) => (100 * n) / r) });
  });
}
function lenderAhead(start: number | null, a: Values, ahead: number): Row[] {
  let loans = start;
  return Array.from({ length: ahead }, () => {
    const before = loans;
    loans = given([loans, a.loanGrowth], (l, g) => l * (1 + share(g)));
    const average = given([before, loans], (x, y) => (x + y) / 2);
    const interest = given([average, a.marginOnLoans], (l, m) => l * share(m));
    const revenue = given([interest, a.feeIncome], (i, f) => i * (1 + share(f)));
    const operatingProfit = given([revenue, a.costToIncome], (r, c) => r * (1 - share(c)));
    const netProfit = afterTax(given([operatingProfit, average, a.creditCost], (p, l, c) => p - l * share(c)), a.taxRate);
    return finish({ revenue, operatingProfit, netProfit, netMargin: given([netProfit, revenue], (n, r) => (100 * n) / r) });
  });
}

type MeasureRow = Pick<ScenarioMeasure, 'key' | 'label' | 'plain' | 'unit'> & { needs: readonly AssumptionKey[]; past: (v: ScenarioYear['values']) => number | null };
const ratio = (part: number | null, whole: number | null) => given([part, whole], (p, w) => (w > 0 ? (100 * p) / w : NaN));
const PROFIT: AssumptionKey[] = ['revenueGrowth', 'operatingMargin', 'otherIncome', 'taxRate'];
const COMPANY: readonly MeasureRow[] = [
  { key: 'revenue', label: 'Revenue', plain: 'Total sales in the year', unit: 'currency', needs: ['revenueGrowth'], past: (v) => v.revenue },
  { key: 'operatingProfit', label: 'Operating profit', plain: 'What is left after running costs, before interest and tax', unit: 'currency', needs: ['revenueGrowth', 'operatingMargin'], past: (v) => v.ebit },
  { key: 'netProfit', label: 'Net profit', plain: 'What is left after all costs and tax', unit: 'currency', needs: PROFIT, past: (v) => v.netIncome },
  { key: 'operatingMargin', label: 'Operating margin', plain: 'Operating profit as a share of revenue', unit: 'percent', needs: ['revenueGrowth', 'operatingMargin'], past: (v) => ratio(v.ebit, v.revenue) },
  { key: 'netMargin', label: 'Net margin', plain: 'Net profit as a share of revenue', unit: 'percent', needs: PROFIT, past: (v) => ratio(v.netIncome, v.revenue) },
  { key: 'freeCashFlow', label: 'Free cash flow', plain: 'Cash left after investing in the business', unit: 'currency', needs: [...PROFIT, 'capex', 'depreciation', 'workingCapital'], past: (v) => given([v.operatingCashFlow, v.capex], (c, x) => c - Math.abs(x)) },
];
const INCOME: AssumptionKey[] = ['loanGrowth', 'marginOnLoans', 'feeIncome'];
const LENDER: readonly MeasureRow[] = [
  { key: 'revenue', label: 'Income', plain: 'Net interest income plus fees and other income', unit: 'currency', needs: INCOME, past: (v) => v.revenue },
  { key: 'operatingProfit', label: 'Profit before bad loans', plain: 'Income less running costs', unit: 'currency', needs: [...INCOME, 'costToIncome'], past: (v) => given([v.pretaxIncome, v.provisions], (p, b) => p + b) },
  { key: 'netProfit', label: 'Net profit', plain: 'What is left after bad loans and tax', unit: 'currency', needs: [...INCOME, 'costToIncome', 'creditCost', 'taxRate'], past: (v) => v.netIncome },
  { key: 'netMargin', label: 'Net margin', plain: 'Net profit as a share of income', unit: 'percent', needs: [...INCOME, 'costToIncome', 'creditCost', 'taxRate'], past: (v) => ratio(v.netIncome, v.revenue) },
];

/** Full years in one currency, newest first, without a missing year between them. */
function usable(all: readonly ScenarioYear[]): ScenarioYear[] {
  const sorted = all.toSorted((x, y) => y.periodEnd.localeCompare(x.periodEnd));
  const end = sorted.findIndex((y, i) => i > 0 && (y.currency !== sorted[0].currency || daysBetween(toTime(y.periodEnd), toTime(sorted[i - 1].periodEnd)) > 365.25 + DATE_SLACK));
  return end < 0 ? sorted : sorted.slice(0, end);
}

export function projectScenario({ entityType, years: all, assumptions, ahead, mergers = [] }: ScenarioInput): ScenarioResult | { error: string } {
  const model = scenarioModel(entityType);
  if (!model) return { error: NO_INSURERS };
  if (!Number.isInteger(ahead) || ahead < SCENARIO_YEARS.min || ahead > SCENARIO_YEARS.max) return { error: `A scenario covers ${SCENARIO_YEARS.min} to ${SCENARIO_YEARS.max} years.` };
  const years = usable(all);
  const latest = years[0];
  if (!latest) return { error: 'We hold no yearly accounts for this company, so there is nothing to start from.' };
  if (latest.values.revenue === null || latest.values.revenue <= 0) return { error: 'The latest yearly accounts do not show revenue, so there is nothing to start from.' };

  const definitions = assumptionsFor(model);
  const wrong = definitions.find((d) => { const v = assumptions[d.key]; return v !== undefined && !(isNumber(v) && v >= d.min && v <= d.max); });
  if (wrong) return { error: `${wrong.label} must be between ${wrong.min}% and ${wrong.max}%.` };

  const base = model === 'company' ? companyBase(years, mergers) : lenderBase(years, mergers);
  const list = definitions.map(({ key, label, plain, min, max, main }): ScenarioAssumption => {
    const now = within(key, base[key]!), own = assumptions[key];
    return { key, label, plain, min, max, main, now, used: own === undefined ? { value: now.value, origin: now.origin } : { value: new Dec(own).toDecimalPlaces(2).toNumber(), origin: 'YOURS' } };
  });
  const pick = (which: 'now' | 'used'): Values => Object.fromEntries(list.map((x) => [x.key, x[which].value]));
  const loans = model === 'lender' ? loansOf(years)?.now ?? null : null;
  const run = (which: 'now' | 'used') => (model === 'company' ? companyAhead(latest, pick(which), ahead) : lenderAhead(loans, pick(which), ahead));
  const [now, yours] = [run('now'), run('used')];
  const past = years.slice(0, HISTORY).reverse();

  const measures = (model === 'company' ? COMPANY : LENDER).map(({ needs, past: read, ...m }): ScenarioMeasure => {
    const missing = (which: 'now' | 'used') => list.filter((x) => needs.includes(x.key) && x[which].value === null);
    const why = (which: 'now' | 'used', rows: Row[]) => {
      if (rows.every((r) => r[m.key] !== null)) return null;
      const gaps = missing(which);
      return gaps.length ? `Needs ${gaps.map((g) => g.label.toLowerCase()).join(' and ')}. ${gaps[0].now.reason}` : model === 'lender' ? 'We do not hold its loans.' : 'The accounts we hold do not show what its customers owe it.';
    };
    const before = past.map((y) => { const v = read(y.values); return isNumber(v) ? v : null; });
    return {
      ...m, reported: before, now: now.map((r) => r[m.key] ?? null), yours: yours.map((r) => r[m.key] ?? null),
      why: { reported: before.includes(null) ? 'The accounts we hold do not show this for every year.' : null, now: why('now', now), yours: why('used', yours) },
    };
  });

  const { values: v } = latest;
  const others = v.pretaxIncome !== null && v.taxExpense !== null && v.netIncome !== null ? v.pretaxIncome - v.taxExpense - v.netIncome : 0;
  return {
    model, formulaVersion: SCENARIO_VERSION, currency: latest.currency,
    reportedEnds: past.map((y) => y.periodEnd), aheadEnds: now.map((_, i) => toDate(shiftMonths(toTime(latest.periodEnd), 12 * (i + 1)))),
    assumptions: list, measures,
    notes: [
      `Starts from the accounts for the year to ${formatPeriod(latest.periodEnd)}. Each assumption is the same in every year ahead.`,
      ...(model === 'company' ? ['Free cash flow ahead is net profit plus depreciation, less capital spending and the extra money tied up in unpaid bills and stock. The reported figure also holds items we do not carry on, such as what the company owes its suppliers. So the first year can move for that reason alone.'] : []),
      ...(v.netIncome !== null && Math.abs(others) > 0.002 * Math.abs(v.netIncome) ? ['Net profit ahead includes the part that belongs to other owners of its subsidiaries. The reported figure does not.'] : []),
    ],
  };
}
