import type { AllowanceView } from '../../contracts/billing.ts';
import { formatDate, formatNumber } from '../../lib/format.ts';

export type Depth = 'quick' | 'deep';
const NAME: Record<Depth, string> = { quick: 'quick answer', deep: 'full report' };

export const canAfford = (a: AllowanceView, depth: Depth): boolean => a[depth].remaining > 0;

/** What sending would use, in words, shown before anything is sent. */
export function costText(a: AllowanceView, depth: Depth): string {
  if (a[depth].remaining > 0) return `Uses 1 of your ${formatNumber(a[depth].remaining)} left`;
  return 'None left';
}
export function exhaustedText(a: AllowanceView, depth: Depth): string {
  const other: Depth = depth === 'quick' ? 'deep' : 'quick';
  // The free full report is a single trial, so it never comes back.
  const renews = depth === 'quick' || a.planId !== 'free';
  const reset = a.resetsAt && renews ? ` Your allowance resets on ${formatDate(a.resetsAt)}.` : '';
  return `You have no ${NAME[depth]}s left.${reset}${canAfford(a, other) ? ` You can still ask for a ${NAME[other]}.` : ''}`;
}
