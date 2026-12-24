import Link from 'next/link';
import type { AllowanceView } from '@/contracts';
import { formatDate, formatNumber } from '@/lib/format';
import { plural } from '@/lib/plural';

/** Questions left, linking to billing. The words are the information; nothing relies on colour. */
export function AllowanceIndicator({ allowance }: { allowance: AllowanceView }) {
  const reset = allowance.resetsAt ? ` Resets ${formatDate(allowance.resetsAt)}.` : '';
  const full = `${plural(allowance.quick.remaining, 'quick answer')} and ${plural(allowance.deep.remaining, 'deep memo')} left.${reset}`;
  return (
    <Link href="/billing" title={full} className="tabular flex min-h-11 items-center rounded-md px-2 text-sm whitespace-nowrap text-ink-soft hover:bg-sunken hover:text-ink sm:min-h-9">
      <span aria-hidden className="sm:hidden">{formatNumber(allowance.quick.remaining)} left</span>
      <span aria-hidden className="hidden sm:inline">{formatNumber(allowance.quick.remaining)} quick · {formatNumber(allowance.deep.remaining)} deep left</span>
      <span className="sr-only">{full} Open plan and billing.</span>
    </Link>
  );
}
