import { LINE_ITEMS, type LineItem, type StatementItems } from '../../contracts/metrics.ts';
import type { FinancePeriod } from '../../contracts/services.ts';
import { isNumber, show, sumMoney } from './decimal.ts';
import { buildSeries, toDate } from './periods.ts';
import { unitScaleJump } from './scale.ts';

export interface IntegrityIssue { rule: string; detail: string }

/** Reported lines are rounded one by one, so identities are checked to 1% of the largest amount involved. */
const IDENTITY_TOLERANCE = 0.01;
/** For "a part cannot exceed its whole". */
const PART_TOLERANCE = 0.005;

const NEVER_NEGATIVE: readonly LineItem[] = [
  'revenue', 'depreciation', 'interestExpense', 'interestIncome', 'receivables', 'inventory', 'currentAssets', 'ppeNet', 'securities', 'totalAssets',
  'currentLiabilities', 'longTermDebt', 'totalDebt', 'totalLiabilities', 'cashAndEquivalents', 'averageEarningAssets', 'grossAdvances',
  'grossNpaAmount', 'netNpaAmount', 'netAdvances', 'riskWeightedAssets', 'deposits', 'casaDeposits', 'borrowings',
];
const NEVER_ZERO: readonly LineItem[] = ['totalAssets', 'sharesOutstanding'];

const PART_OF: readonly (readonly [part: LineItem, whole: LineItem, rule: string])[] = [
  ['netNpaAmount', 'grossNpaAmount', 'net_npa_within_gross_npa'],
  ['grossNpaAmount', 'grossAdvances', 'gross_npa_within_loans'],
  ['netAdvances', 'grossAdvances', 'net_loans_within_gross_loans'],
  ['casaDeposits', 'deposits', 'casa_within_deposits'],
  ['currentAssets', 'totalAssets', 'current_assets_within_total'],
  ['currentLiabilities', 'totalLiabilities', 'current_liabilities_within_total'],
  ['longTermDebt', 'totalDebt', 'long_term_debt_within_total'],
  ['ebit', 'ebitda', 'ebit_within_ebitda'],
];

const within = (a: number, b: number, scale: number, tolerance: number): boolean => Math.abs(a - b) <= tolerance * Math.abs(scale);

function difference(items: StatementItems, total: LineItem, from: LineItem, less: LineItem, rule: string): IntegrityIssue[] {
  const [t, a, b] = [items[total], items[from], items[less]];
  if (!isNumber(t) || !isNumber(a) || !isNumber(b)) return [];
  const expected = sumMoney([a, -b]);
  return within(t, expected, Math.max(Math.abs(a), Math.abs(b)), IDENTITY_TOLERANCE) ? []
    : [{ rule, detail: `${total} is ${show(t, 2)} but ${from} minus ${less} is ${show(expected, 2)}` }];
}

function balanceSheet(items: StatementItems): IntegrityIssue[] {
  const { totalAssets: assets, totalLiabilities: liabilities, shareholdersEquity: equity, minorityInterest } = items;
  if (!isNumber(assets) || !isNumber(liabilities) || !isNumber(equity)) return [];
  const minority = isNumber(minorityInterest) ? minorityInterest : 0;
  // Some sources already include minority interest in equity, so either reading may balance.
  const totals = [sumMoney([liabilities, equity, minority]), sumMoney([liabilities, equity])];
  if (totals.some((t) => within(assets, t, assets, IDENTITY_TOLERANCE))) return [];
  return [{ rule: 'balance_sheet_identity', detail: `totalAssets is ${show(assets, 2)} but liabilities, equity and minority interest add to ${show(totals[0], 2)}` }];
}

/** Checks inside one statement. Items that were not reported are skipped: a gap is not an error. */
export function checkIntegrity(items: StatementItems): IntegrityIssue[] {
  const issues: IntegrityIssue[] = [];
  for (const item of LINE_ITEMS) {
    const v = items[item];
    if (v !== null && v !== undefined && !isNumber(v)) issues.push({ rule: 'not_a_number', detail: `${item} is not a finite number` });
  }
  for (const item of NEVER_NEGATIVE) {
    const v = items[item];
    if (isNumber(v) && v < 0) issues.push({ rule: 'impossible_sign', detail: `${item} is negative (${show(v, 2)})` });
  }
  for (const item of NEVER_ZERO) {
    const v = items[item];
    if (isNumber(v) && (v === 0 || (item === 'sharesOutstanding' && v < 0))) issues.push({ rule: 'impossible_value', detail: `${item} is ${show(v, 2)}` });
  }
  issues.push(
    ...balanceSheet(items),
    ...difference(items, 'grossProfit', 'revenue', 'costOfRevenue', 'gross_profit_identity'),
    ...difference(items, 'netInterestIncome', 'interestIncome', 'interestExpense', 'net_interest_income_identity'),
  );
  for (const [part, whole, rule] of PART_OF) {
    const [p, w] = [items[part], items[whole]];
    if (isNumber(p) && isNumber(w) && p > w && !within(p, w, w, PART_TOLERANCE)) {
      issues.push({ rule, detail: `${part} (${show(p, 2)}) is larger than ${whole} (${show(w, 2)})` });
    }
  }
  return issues;
}

export interface SequenceIssue extends IntegrityIssue { periodEnd: string }

/** Checks between periods, which a single statement cannot show: unit mix-ups, currency changes and moved year ends. */
export function checkPeriodSequence(periods: readonly FinancePeriod[]): SequenceIssue[] {
  const issues: SequenceIssue[] = [];
  for (const type of ['ANNUAL', 'QUARTER'] as const) {
    const { entries } = buildSeries(periods, type);
    entries.forEach((entry, i) => {
      const add = (rule: string, detail: string) => issues.push({ rule, detail, periodEnd: entry.period.periodEnd });
      const previous = entries[i - 1];
      if (!previous) return;
      const since = toDate(previous.time);
      if (previous.period.currency !== entry.period.currency) add('currency_change', `Currency moved from ${previous.period.currency} to ${entry.period.currency} since ${since}`);
      const jump = unitScaleJump(previous.period.items, entry.period.items);
      if (jump !== null) add('unit_scale_jump', `Most amounts moved about ${jump.toLocaleString('en-US')} times since ${since}, which suggests different units (for example lakh and crore)`);
      if (!entry.regularLength) add('fiscal_year_change', `The year does not cover 12 months: the previous year ended ${since}`);
    });
  }
  return issues;
}
