import { cn } from '@/lib/utils';
import { BRAND } from '@/lib/brand';

/** A pen-drawn spiral that widens with each turn, over one highlighter stroke. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 32 32" className={cn('size-7 shrink-0', className)} fill="none">
      <path d="M3 27h26" stroke="var(--marker)" strokeWidth="6" />
      <path d="M15 16a2 2 0 0 1 4 0a4 4 0 0 1-8 0a6 6 0 0 1 12 0a8 8 0 0 1-16 0a10 10 0 0 1 20 0" stroke="var(--pen)" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}
export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2 font-display text-xl font-semibold tracking-tight', className)}>
      <LogoMark />{BRAND.name}
    </span>
  );
}
