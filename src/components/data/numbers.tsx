import { formatMoney, formatPercent, formatRatio, type CurrencyCode } from '@/lib/format';
import { cn } from '@/lib/utils';
import { NotAvailable } from './not-available';

interface NumberProps { value: number | null | undefined; reason?: string | null; className?: string }

export function Money({ value, currency = 'INR', compact, digits, reason, className }: NumberProps & { currency?: CurrencyCode; compact?: boolean; digits?: number }) {
  if (value == null || !Number.isFinite(value)) return <NotAvailable reason={reason} className={className} />;
  return <span className={cn('tabular whitespace-nowrap', className)}>{formatMoney(value, currency, { compact, digits })}</span>;
}

/** 23.4 means 23.4%. `signed` adds +; `tone` colours gains and losses, always alongside the sign. */
export function Percent({ value, signed, tone, digits, reason, className }: NumberProps & { signed?: boolean; tone?: boolean; digits?: number }) {
  if (value == null || !Number.isFinite(value)) return <NotAvailable reason={reason} className={className} />;
  const color = tone && value !== 0 ? (value > 0 ? 'text-up' : 'text-down') : undefined;
  return <span className={cn('tabular whitespace-nowrap', color, className)}>{formatPercent(value, { signed: signed ?? tone, digits })}</span>;
}

export function Ratio({ value, digits, reason, className }: NumberProps & { digits?: number }) {
  if (value == null || !Number.isFinite(value)) return <NotAvailable reason={reason} className={className} />;
  return <span className={cn('tabular whitespace-nowrap', className)}>{formatRatio(value, digits)}</span>;
}
