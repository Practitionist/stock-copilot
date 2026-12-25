/**
 * Every number and date shown to a user goes through here. Output must be identical on server and
 * browser, so dates use an explicit timezone and our own month names (ICU versions disagree on "Sep"/"Sept").
 */
export type CurrencyCode = 'INR' | 'USD';
/** `finePercent`: shares so small that the second decimal tells companies apart, such as bad loans of 1.15% and 1.20%. */
export type UnitKind = 'percent' | 'finePercent' | 'ratio' | 'currency' | 'score' | 'days' | 'count';

export const NOT_AVAILABLE = 'Not available';
const MINUS = '\u2212';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

function grouped(value: number, locale: 'en-IN' | 'en-US', min: number, max: number): string {
  return new Intl.NumberFormat(locale, { minimumFractionDigits: min, maximumFractionDigits: max }).format(value);
}
/** Prefix sign that never produces "-0". `digits` is the rounding used by the caller. */
function sign(value: number, digits: number, explicitPlus = false): string {
  const factor = 10 ** digits;
  if (Math.round(Math.abs(value) * factor) === 0) return '';
  if (value < 0) return MINUS;
  return explicitPlus ? '+' : '';
}

export function formatNumber(value: number | null | undefined, maxDigits = 2, currency: CurrencyCode = 'INR'): string {
  if (value == null || !Number.isFinite(value)) return NOT_AVAILABLE;
  return sign(value, maxDigits) + grouped(Math.abs(value), currency === 'USD' ? 'en-US' : 'en-IN', 0, maxDigits);
}

export interface MoneyOptions {
  /** Large values as lakh/crore (INR) or million/billion/trillion (USD). */
  compact?: boolean;
  /** Fraction digits for values that are not compacted. */
  digits?: number;
}

const INR_SCALES = [{ at: 1e7, word: 'crore' }, { at: 1e5, word: 'lakh' }] as const;
const USD_SCALES = [{ at: 1e12, word: 'trillion' }, { at: 1e9, word: 'billion' }, { at: 1e6, word: 'million' }] as const;

export function formatMoney(value: number | null | undefined, currency: CurrencyCode = 'INR', options: MoneyOptions = {}): string {
  if (value == null || !Number.isFinite(value)) return NOT_AVAILABLE;
  const abs = Math.abs(value);
  const locale = currency === 'INR' ? 'en-IN' : 'en-US';
  const symbol = currency === 'INR' ? '₹' : '$';
  if (options.compact) {
    const scale = (currency === 'INR' ? INR_SCALES : USD_SCALES).find((s) => abs >= s.at);
    if (scale) return `${sign(value, 0)}${symbol}${grouped(abs / scale.at, locale, 0, 2)} ${scale.word}`;
  }
  const digits = options.digits ?? (Number.isInteger(value) ? 0 : 2);
  return `${sign(value, digits)}${symbol}${grouped(abs, locale, digits, digits)}`;
}
export const formatInr = (value: number | null | undefined, options?: MoneyOptions) => formatMoney(value, 'INR', options);
export const formatUsd = (value: number | null | undefined, options?: MoneyOptions) => formatMoney(value, 'USD', options);

/** Plan and payment amounts are stored in minor units (paise, cents). */
export function formatMinor(amountMinor: number, currency: string): string {
  return formatMoney(amountMinor / 100, currency === 'USD' ? 'USD' : 'INR');
}

/** Values are already in percent: 23.4 means 23.4%. */
export function formatPercent(value: number | null | undefined, options: { signed?: boolean; digits?: number } = {}): string {
  if (value == null || !Number.isFinite(value)) return NOT_AVAILABLE;
  const digits = options.digits ?? 1;
  return `${sign(value, digits, options.signed)}${grouped(Math.abs(value), 'en-IN', digits, digits)}%`;
}

export function formatRatio(value: number | null | undefined, digits = 2): string {
  if (value == null || !Number.isFinite(value)) return NOT_AVAILABLE;
  return `${sign(value, digits)}${grouped(Math.abs(value), 'en-IN', digits, digits)}×`;
}

export function formatByUnit(value: number | null | undefined, unit: UnitKind, currency: CurrencyCode = 'INR'): string {
  if (value == null || !Number.isFinite(value)) return NOT_AVAILABLE;
  switch (unit) {
    case 'percent': return formatPercent(value);
    case 'finePercent': return formatPercent(value, { digits: 2 });
    case 'ratio': return formatRatio(value);
    case 'currency': return formatMoney(value, currency, { compact: true });
    case 'days': return `${formatNumber(value, 0)} ${Math.round(value) === 1 ? 'day' : 'days'}`;
    case 'score': return formatNumber(value, 2);
    case 'count': return formatNumber(value, 0, currency);
  }
}

const FINE: ReadonlySet<string> = new Set(['gross_npa', 'net_npa', 'nim', 'roa', 'credit_cost']);
export const shownUnit = <U extends UnitKind>(metricKey: string, unit: U): U | 'finePercent' => (unit === 'percent' && FINE.has(metricKey) ? 'finePercent' : unit);

/** Formats a metric in the currency its accounts use, never the share's. An amount without a known currency is not shown. */
export function formatMetric(point: { value: number | null; currency: string | null }, unit: UnitKind): string {
  if (unit !== 'currency') return formatByUnit(point.value, unit);
  return point.currency === 'INR' || point.currency === 'USD' ? formatByUnit(point.value, unit, point.currency) : NOT_AVAILABLE;
}
const CURRENCY_NAMES: Record<string, string> = { INR: 'rupees', USD: 'US dollars' };
export const currencyName = (code: string): string => CURRENCY_NAMES[code] ?? code;

const IST = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
function istParts(value: string | Date): { y: number; m: number; d: number; hh: number; mm: number } | null {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const parts = Object.fromEntries(IST.formatToParts(date).map((p) => [p.type, Number(p.value)]));
  return { y: parts.year!, m: parts.month!, d: parts.day!, hh: parts.hour!, mm: parts.minute! };
}

/** "24 Dec 2026". A date-only ISO string keeps its calendar date. */
export function formatDate(value: string | Date | null | undefined): string {
  const p = value == null ? null : istParts(value);
  return p ? `${p.d} ${MONTHS[p.m - 1]} ${p.y}` : NOT_AVAILABLE;
}
/** "24 Dec 2026, 3:30 pm IST". */
export function formatDateTime(value: string | Date | null | undefined): string {
  const p = value == null ? null : istParts(value);
  if (!p) return NOT_AVAILABLE;
  const hour = p.hh % 12 === 0 ? 12 : p.hh % 12;
  return `${p.d} ${MONTHS[p.m - 1]} ${p.y}, ${hour}:${String(p.mm).padStart(2, '0')} ${p.hh < 12 ? 'am' : 'pm'} IST`;
}
/** Column heading for a reporting period: "Mar 2026". */
export function formatPeriod(periodEnd: string): string {
  const p = istParts(periodEnd);
  return p ? `${MONTHS[p.m - 1]} ${p.y}` : periodEnd;
}
