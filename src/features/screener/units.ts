import { METRIC_BY_KEY, type MetricGroup } from '../../contracts/metrics.ts';
import { amountCurrency, type ScreenQuery } from '../../contracts/screener.ts';
import { formatMoney, type CurrencyCode } from '../../lib/format.ts';
import { parseTyped, plainDigits, shiftDecimal } from '../../lib/typed-number.ts';

/** Where the page shows the companies. The keyboard moves there when a new list arrives. */
export const RESULTS_ID = 'results';
export const OPERATOR_LABEL = { GT: 'above', GTE: 'at least', LT: 'below', LTE: 'at most' } as const;
export const GROUP_LABEL: Record<MetricGroup, string> = {
  growth: 'Growth', profitability: 'Profitability', cash: 'Cash', balance: 'Debt and balance sheet', valuation: 'Price compared with the business',
  forensic: 'Accounting checks', lender: 'Banks and lenders only', ownership: 'Ownership',
};
type Country = ScreenQuery['country'];
type Filter = ScreenQuery['filters'][number];

/** People type amounts in crore or million; the screen itself works in full units. `places` moves the decimal point. */
export const AMOUNT_UNIT: Record<CurrencyCode, { places: number; hint: string }> = { INR: { places: 7, hint: '₹ crore' }, USD: { places: 6, hint: '$ million' } };
export const isAmount = (metricKey: string): boolean => METRIC_BY_KEY.get(metricKey)?.unit === 'currency';
export const currencyOf = (country: Country): CurrencyCode | null => (country === 'IN' ? 'INR' : country === 'US' ? 'USD' : null);
const MONEY = { INR: 'rupees', USD: 'dollars' } as const;

/** One filter as typed. An amount keeps the currency it was typed in, whatever happens to the market above it. */
export interface Row { id: number; metricKey: string; operator: Filter['operator']; value: string; /** Null: an address or saved screen that never said which currency it meant. */ currency: CurrencyCode | null }

export function unitHint(row: Pick<Row, 'metricKey' | 'currency'>): string {
  if (isAmount(row.metricKey)) return row.currency ? AMOUNT_UNIT[row.currency].hint : 'full amount';
  const unit = METRIC_BY_KEY.get(row.metricKey)?.unit;
  return unit === 'percent' ? '%' : unit === 'ratio' ? 'times' : unit === 'days' ? 'days' : unit === 'score' ? 'score' : 'number';
}
const placesOf = (row: Pick<Row, 'metricKey' | 'currency'>) => (isAmount(row.metricKey) && row.currency ? AMOUNT_UNIT[row.currency].places : 0);

export const toRows = (q: ScreenQuery): Row[] => q.filters.map((f, id): Row => {
  const row = { id, metricKey: f.metricKey, operator: f.operator, currency: amountCurrency(q) };
  return { ...row, value: plainDigits(shiftDecimal(f.value, -placesOf(row))) };
});
export function rowValue(row: Row): number | null {
  const typed = parseTyped(row.value);
  return typed === null ? null : shiftDecimal(typed, placesOf(row));
}
/** Naming the currency of an amount that had none keeps the amount. Changing ₹ to $ keeps the digits: we never convert. */
export function withCurrency(row: Row, currency: CurrencyCode): Row {
  const next = { ...row, currency };
  const value = row.currency === null ? rowValue(row) : null;
  return value === null ? next : { ...next, value: plainDigits(shiftDecimal(value, -placesOf(next))) };
}
/** Another market changes the currency only of amounts that are still empty. A typed amount is left as it was typed. */
export const withMarket = (rows: readonly Row[], country: Country): Row[] => {
  const currency = currencyOf(country);
  return rows.map((r) => (!currency ? r : r.currency === null && r.value.trim() ? withCurrency(r, currency) : r.value.trim() ? r : { ...r, currency }));
};
/** The amount in words, so a slip of a zero is easy to see. */
export function amountInWords(row: Row): string | null {
  const value = isAmount(row.metricKey) && row.currency ? rowValue(row) : null;
  return value === null || !row.currency ? null : formatMoney(value, row.currency, { compact: true });
}

/** What the form says, as a screen that can run, or the reason it cannot. Zero is the same in every currency. */
export function readRows(rows: readonly Row[], country: Country): Pick<ScreenQuery, 'filters' | 'currency'> & { note: string | null } | { error: string; rowId: number } {
  const label = (r: Row) => METRIC_BY_KEY.get(r.metricKey)!.label;
  const filters: Filter[] = [];
  let first: { currency: CurrencyCode; label: string } | null = null;
  for (const r of rows) {
    const value = rowValue(r);
    if (value === null) return { error: `Enter a number for ${label(r)}, or remove that filter.`, rowId: r.id };
    filters.push({ metricKey: r.metricKey, operator: r.operator, value });
    if (!isAmount(r.metricKey) || value === 0) continue;
    if (!r.currency) return { error: `Choose rupees or dollars for ${label(r)}.`, rowId: r.id };
    if (first && first.currency !== r.currency) return { error: 'One screen can use amounts in rupees or in dollars, not both.', rowId: r.id };
    if (country === 'US' && r.currency === 'INR') return { error: `${label(r)} is in rupees, but the market is United States. Change the unit or the market. We do not convert between currencies.`, rowId: r.id };
    first ??= { currency: r.currency, label: label(r) };
  }
  // The country's own currency needs no words.
  if (!first || first.currency === currencyOf(country)) return { filters, note: null };
  return { filters, currency: first.currency, note: `Only companies whose accounts are in ${MONEY[first.currency]} can match, because ${first.label} is an amount in ${MONEY[first.currency]}. We do not convert between currencies.` };
}
