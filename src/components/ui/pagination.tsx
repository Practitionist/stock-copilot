import Link from 'next/link';
import { cn } from '@/lib/utils';
import { buttonClasses } from './button';

export interface PaginationProps { page: number; pageCount: number; hrefFor: (page: number) => string; label?: string; className?: string }

/** Previous / next with the position in words. Renders nothing for a single page. */
export function Pagination({ page, pageCount, hrefFor, label = 'Pagination', className }: PaginationProps) {
  if (pageCount <= 1) return null;
  const step = (to: number, text: string, enabled: boolean) =>
    enabled ? <Link href={hrefFor(to)} className={buttonClasses('secondary', 'sm')}>{text}</Link>
      : <span aria-disabled="true" className={buttonClasses('secondary', 'sm', 'opacity-55')}>{text}</span>;
  return (
    <nav aria-label={label} className={cn('flex items-center justify-between gap-3', className)}>
      {step(page - 1, 'Previous', page > 1)}
      <span className="tabular text-sm text-ink-soft">Page {page} of {pageCount}</span>
      {step(page + 1, 'Next', page < pageCount)}
    </nav>
  );
}
