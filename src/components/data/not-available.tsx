'use client';
import { Popover } from '@/components/ui/popover';
import { NOT_AVAILABLE } from '@/lib/format';
import { cn } from '@/lib/utils';

/** Missing data always says why. Never replace this with a zero, a dash or an estimate. */
export function NotAvailable({ reason, className }: { reason?: string | null; className?: string }) {
  return (
    <Popover
      title={NOT_AVAILABLE}
      triggerClassName={cn('inline-flex min-h-6 cursor-help items-center text-left text-[13px] whitespace-nowrap text-ink-faint underline decoration-dotted underline-offset-4', className)}
      triggerProps={{ 'aria-label': `${NOT_AVAILABLE}. Show why` }}
      trigger={NOT_AVAILABLE}
    >
      {reason?.trim() || 'No source we can use reports this yet.'}
    </Popover>
  );
}
