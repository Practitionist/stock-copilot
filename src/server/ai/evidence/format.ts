import type { FactUnit } from '../validation/factsheet.ts';

export type Currency = 'INR' | 'USD';
const num = (v: number, max: number, locale: string, min = 0) => v.toLocaleString(locale, { maximumFractionDigits: max, minimumFractionDigits: min });

/** One display string per value, used in prompts, citations and facts-only answers. */
export function displayValue(value: number | null, unit: FactUnit, currency?: Currency): string {
  if (value === null) return 'Not available';
  switch (unit) {
    case 'percent': return `${num(value, 2, 'en-IN')}%`;
    case 'points': return `${num(value, 2, 'en-IN')} percentage points`;
    case 'fraction': return `${num(value * 100, 2, 'en-IN')}%`;
    case 'currency': return money(value, currency);
    default: return num(value, 2, 'en-IN');
  }
}

function money(value: number, currency: Currency | undefined): string {
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  if (currency === 'USD') {
    if (abs >= 1e9) return `${sign}$${num(abs / 1e9, 2, 'en-US')} billion`;
    if (abs >= 1e6) return `${sign}$${num(abs / 1e6, 2, 'en-US')} million`;
    return `${sign}$${num(abs, 2, 'en-US')}`;
  }
  const mark = currency === 'INR' ? '₹' : '';
  if (abs >= 1e7) return `${sign}${mark}${num(abs / 1e7, 2, 'en-IN')} crore`;
  if (abs >= 1e5) return `${sign}${mark}${num(abs / 1e5, 2, 'en-IN')} lakh`;
  return `${sign}${mark}${num(abs, 2, 'en-IN')}`;
}

const DATE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
export const longDate = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? iso : DATE.format(d); };
export const periodLabel = (periodType: 'ANNUAL' | 'QUARTER', periodEnd: string) => `${periodType === 'ANNUAL' ? 'year' : 'quarter'} to ${longDate(periodEnd)}`;
