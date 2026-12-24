import { formatByUnit, formatMoney, type CurrencyCode, type UnitKind } from '@/lib/format';

const LAKH_CRORE = 1e12, THOUSAND_CRORE = 1e10;
/**
 * The figure as people say it, for tiles and readouts: "₹27.11 lakh crore", "₹67,351 crore". The table behind each
 * chart and its CSV keep the longer form.
 */
export function amount(value: number | null | undefined, unit: UnitKind, currency: CurrencyCode = 'INR'): string {
  if (unit !== 'currency' || currency !== 'INR' || value == null || !Number.isFinite(value) || Math.abs(value) < THOUSAND_CRORE) return formatByUnit(value, unit, currency);
  const [size, digits, word] = Math.abs(value) >= LAKH_CRORE ? [LAKH_CRORE, 2, 'lakh crore'] as const : [1e7, 0, 'crore'] as const;
  return `${formatMoney(value / size, 'INR', { digits })} ${word}`;
}
