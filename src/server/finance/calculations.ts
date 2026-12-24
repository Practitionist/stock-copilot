import type { FinanceEngine } from '../../contracts/services.ts';
import { cagr } from './core/returns.ts';
import { Dec, isNumber } from './decimal.ts';

type Result = ReturnType<FinanceEngine['calculate']>;
interface Calculation {
  name: string; description: string; args: string[]; unit: string; label: string;
  /** Null when the answer is undefined, for example division by zero. */
  run: (...args: number[]) => InstanceType<typeof Dec> | null;
}

const d = (v: number) => new Dec(v);
const over = (a: InstanceType<typeof Dec>, b: number) => (b === 0 ? null : a.div(b));
const scaled = (name: string, from: string, to: string, unit: string, factor: number, multiply = false): Calculation => ({
  name, description: `Convert ${from} to ${to}`, args: ['amount'], unit, label: `Amount in ${to}`,
  run: (amount) => (multiply ? d(amount).times(factor) : d(amount).div(factor)),
});

const CALCULATIONS: readonly Calculation[] = [
  { name: 'growth_pct', description: 'Percentage change from start to end. Start must be above zero', args: ['start', 'end'], unit: 'percent', label: 'Change', run: (s, e) => (s > 0 ? d(e).minus(s).div(s).times(100) : null) },
  { name: 'cagr_pct', description: 'Average yearly growth from start to end over a number of years. Start must be above zero', args: ['start', 'end', 'years'], unit: 'percent', label: 'Average yearly growth', run: (s, e, y) => { const g = cagr(s, e, y); return g === null || !isNumber(g) ? null : d(g).times(100); } },
  { name: 'percentage_point_change', description: 'Difference between two percentages, in percentage points', args: ['startPct', 'endPct'], unit: 'percentage points', label: 'Change in percentage points', run: (s, e) => d(e).minus(s) },
  { name: 'ratio', description: 'One value divided by another', args: ['numerator', 'denominator'], unit: 'ratio', label: 'Ratio', run: (a, b) => over(d(a), b) },
  { name: 'percentage_share', description: 'A part as a percentage of a whole. Whole must be above zero', args: ['part', 'whole'], unit: 'percent', label: 'Share of total', run: (p, w) => (w > 0 ? d(p).times(100).div(w) : null) },
  { name: 'difference', description: 'First value minus second value', args: ['value', 'subtract'], unit: 'same as inputs', label: 'Difference', run: (a, b) => d(a).minus(b) },
  { name: 'sum', description: 'Two values added together', args: ['first', 'second'], unit: 'same as inputs', label: 'Total', run: (a, b) => d(a).plus(b) },
  { name: 'average', description: 'Mean of two values, for example opening and closing balance', args: ['first', 'second'], unit: 'same as inputs', label: 'Average', run: (a, b) => d(a).plus(b).div(2) },
  { name: 'per_share', description: 'A total amount divided by the number of shares', args: ['amount', 'shares'], unit: 'currency', label: 'Per share', run: (a, s) => (s > 0 ? d(a).div(s) : null) },
  { name: 'days_outstanding', description: 'Days of sales or cost held in a balance: 365 x balance / yearly amount', args: ['balance', 'yearlyAmount'], unit: 'days', label: 'Days outstanding', run: (b, y) => (y > 0 ? d(b).times(365).div(y) : null) },
  { name: 'cash_cycle_days', description: 'Receivable days plus inventory days minus payable days', args: ['receivableDays', 'inventoryDays', 'payableDays'], unit: 'days', label: 'Cash cycle', run: (r, i, p) => d(r).plus(i).minus(p) },
  { name: 'convert_currency', description: 'An amount multiplied by an exchange rate (units of the target currency for one unit of the source)', args: ['amount', 'rate'], unit: 'currency', label: 'Converted amount', run: (a, r) => (r > 0 ? d(a).times(r) : null) },
  scaled('to_lakh', 'an absolute amount', 'lakh', 'lakh', 1e5),
  scaled('to_crore', 'an absolute amount', 'crore', 'crore', 1e7),
  scaled('to_million', 'an absolute amount', 'million', 'million', 1e6),
  scaled('from_crore', 'crore', 'an absolute amount', 'currency', 1e7, true),
];
const BY_NAME = new Map(CALCULATIONS.map((c) => [c.name, c]));

export const calculations: FinanceEngine['calculations'] = CALCULATIONS.map(({ name, description, args }) => ({ name, description, args }));

/** Results are kept to 12 significant digits; showing fewer is the caller's choice. */
export function calculate(name: string, args: Record<string, number>): Result {
  const calculation = BY_NAME.get(name);
  if (!calculation) return null;
  const values = calculation.args.map((a) => (Object.hasOwn(args, a) ? args[a] : undefined));
  if (!values.every(isNumber)) return null;
  const value = calculation.run(...values)?.toSignificantDigits(12).toNumber();
  if (!isNumber(value)) return null;
  return { value, unit: calculation.unit, label: calculation.label, formulaVersion: `${name}@1` };
}
