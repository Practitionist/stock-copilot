import type { LineItem } from '../../contracts/metrics.ts';
import type { StatementLineKey, StatementLines } from '../../contracts/services.ts';

/** The three statements as a reader expects them. `total` rows are the ones to look at first. */
export interface StatementRow { key: StatementLineKey | 'freeCashFlow'; label: string; total?: boolean }
export interface Statement { id: 'income' | 'balance' | 'cash'; title: string; rows: readonly StatementRow[] }
const r = (key: StatementRow['key'], label: string, total = false): StatementRow => ({ key, label, total });

const CASH = { id: 'cash', title: 'Cash flow', rows: [r('operatingCashFlow', 'Cash from operations', true), r('capex', 'Spent on buildings, equipment and software'), r('freeCashFlow', 'Free cash flow', true)] } as const;
export const GENERAL_STATEMENTS: readonly Statement[] = [
  { id: 'income', title: 'Profit and loss', rows: [
    r('revenue', 'Revenue', true), r('costOfRevenue', 'Cost of sales'), r('grossProfit', 'Gross profit', true), r('operatingExpenses', 'Running costs, after other operating income'), r('ebit', 'Operating profit (EBIT)', true),
    r('interestExpense', 'Interest paid'), r('pretaxIncome', 'Profit before tax', true), r('taxExpense', 'Tax'), r('netIncome', 'Net profit', true), r('depreciation', 'Depreciation, included above'),
  ] },
  { id: 'balance', title: 'Balance sheet', rows: [
    r('cashAndEquivalents', 'Cash'), r('receivables', 'Owed by customers'), r('inventory', 'Stock'), r('currentAssets', 'Current assets', true), r('ppeNet', 'Buildings and equipment'), r('totalAssets', 'Total assets', true),
    r('currentLiabilities', 'Current liabilities', true), r('longTermDebt', 'Long-term debt'), r('totalDebt', 'Total debt'), r('totalLiabilities', 'Total liabilities', true), r('retainedEarnings', 'Retained profit'), r('minorityInterest', 'Owners of part of its subsidiaries'), r('shareholdersEquity', 'Shareholders’ money', true),
  ] },
  CASH,
];
export const LENDER_STATEMENTS: readonly Statement[] = [
  { id: 'income', title: 'Profit and loss', rows: [
    r('interestIncome', 'Interest earned'), r('interestExpense', 'Interest paid'), r('netInterestIncome', 'Net interest income', true), r('revenue', 'Revenue, after interest paid', true), r('provisions', 'Set aside for bad loans'),
    r('pretaxIncome', 'Profit before tax', true), r('taxExpense', 'Tax'), r('netIncome', 'Net profit', true),
  ] },
  { id: 'balance', title: 'Balance sheet', rows: [
    r('cashAndEquivalents', 'Cash'), r('grossAdvances', 'Loans'), r('netAdvances', 'Loans, after money set aside'), r('grossNpaAmount', 'Bad loans'), r('totalAssets', 'Total assets', true),
    r('deposits', 'Deposits', true), r('casaDeposits', 'Of which current and savings accounts'), r('borrowings', 'Borrowing'), r('totalLiabilities', 'Total liabilities', true), r('minorityInterest', 'Owners of part of its subsidiaries'), r('shareholdersEquity', 'Shareholders’ money', true),
  ] },
  { ...CASH, rows: CASH.rows.slice(0, 1) },
];

/** Free cash flow is the one row we work out here; companies report spending with either sign. */
export function rowValue(l: StatementLines, key: StatementRow['key']): number | null {
  if (key !== 'freeCashFlow') return l.values[key];
  const { operatingCashFlow: cash, capex } = l.values;
  return cash === null || capex === null ? null : cash - Math.abs(capex);
}
export const isWorkedOut = (l: StatementLines, key: StatementRow['key']): boolean => key === 'freeCashFlow' || l.derived.includes(key);

const DAY = 86_400_000;
const daysBetween = (a: string, b: string) => (Date.parse(a) - Date.parse(b)) / DAY;
export interface TwelveMonths { periodEnd: string; currency: string; sums: Partial<Record<LineItem, number | null>>; before: Partial<Record<LineItem, number | null>> | null }
/**
 * The last four quarters added up, and the four before them. Null when the newest quarter is not newer than the newest
 * year, or when the quarters are not four in a row in one currency. A line missing in any quarter stays missing.
 */
export function lastTwelveMonths(quarters: readonly StatementLines[], newestYear: string | null, keys: readonly LineItem[]): TwelveMonths | null {
  const sorted = [...quarters].sort((a, b) => b.periodEnd.localeCompare(a.periodEnd));
  const run = (from: number): StatementLines[] | null => {
    const four = sorted.slice(from, from + 4);
    // Three quarters lie between the first and last end. Retailers with 12 and 16-week quarters vary by a few weeks.
    if (four.length < 4 || four.some((q) => q.currency !== four[0]!.currency)) return null;
    const gaps = four.slice(1).map((q, i) => daysBetween(four[i]!.periodEnd, q.periodEnd));
    return gaps.every((g) => g >= 77 && g <= 126) ? four : null;
  };
  const now = run(0);
  if (!now || (newestYear && daysBetween(now[0]!.periodEnd, newestYear) <= 10)) return null;
  const earlier = run(4);
  const comparable = earlier && earlier[0]!.currency === now[0]!.currency && Math.abs(daysBetween(now[0]!.periodEnd, earlier[0]!.periodEnd) - 365) <= 10 ? earlier : null;
  // A line that changed meaning inside the eight quarters cannot be compared across the change.
  const total = (four: StatementLines[], key: LineItem) => (four.every((q) => q.values[key] !== null) ? four.reduce((a, q) => a + q.values[key]!, 0) : null);
  const moved = (key: LineItem) => sorted.slice(0, 7).some((q) => q.breaks.includes(key));
  return {
    periodEnd: now[0]!.periodEnd, currency: now[0]!.currency,
    sums: Object.fromEntries(keys.map((k) => [k, sorted.slice(0, 3).some((q) => q.breaks.includes(k)) ? null : total(now, k)])),
    before: comparable && Object.fromEntries(keys.map((k) => [k, moved(k) ? null : total(comparable, k)])),
  };
}
