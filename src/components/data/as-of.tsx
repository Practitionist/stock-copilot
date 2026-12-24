import { formatDate, formatDateTime } from '@/lib/format';
import { sourceLabel } from '@/lib/source-label';
import { cn } from '@/lib/utils';
import { externalUrl } from './safe-url';

export interface AsOfProps { date: string | null | undefined; label?: string; source?: string | null; sourceUrl?: string | null; withTime?: boolean; className?: string }

/** "As of 31 Mar 2026 · SEC EDGAR". Put one next to any figure or group of figures. */
export function AsOf({ date, label = 'As of', source, sourceUrl, withTime, className }: AsOfProps) {
  const url = externalUrl(sourceUrl);
  const from = sourceLabel(source);
  return (
    <span className={cn('text-[13px] text-ink-faint', className)}>
      {date ? <>{label} <time dateTime={date}>{withTime ? formatDateTime(date) : formatDate(date)}</time></> : 'Date not available'}
      {from ? <> · {url ? <a href={url} target="_blank" rel="noreferrer" className="underline underline-offset-4">{from}</a> : from}</> : null}
    </span>
  );
}
