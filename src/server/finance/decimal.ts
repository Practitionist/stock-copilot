import { Decimal } from 'decimal.js';

/** Own constructor, so another module changing Decimal's global precision cannot change our results. */
export const Dec = Decimal.clone({ precision: 34, rounding: Decimal.ROUND_HALF_UP });

export const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Exact sum of money amounts. NaN if any amount is not a finite number. */
export const sumMoney = (values: readonly number[]): number =>
  values.every(isNumber) ? values.reduce((total, v) => total.plus(v), new Dec(0)).toNumber() : NaN;

/** Exact product, for price x shares. */
export const multiplyMoney = (a: number, b: number): number => (isNumber(a) && isNumber(b) ? new Dec(a).times(b).toNumber() : NaN);

/** Money is kept to 2 decimals (paise or cents). */
export const roundMoney = (v: number): number => (isNumber(v) ? new Dec(v).toDecimalPlaces(2).toNumber() : NaN);

/** Everything else is kept to 12 significant digits: removes binary noise such as 20.000000000000004, nothing visible. */
export const roundRatio = (v: number): number => (isNumber(v) ? new Dec(v).toSignificantDigits(12).toNumber() : NaN);

/** Compact number for explanations: at most `places` decimals, no trailing zeros. */
export const show = (v: number, places = 1): string => new Dec(v).toDecimalPlaces(places).toString();
