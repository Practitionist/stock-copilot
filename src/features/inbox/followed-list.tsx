import Link from 'next/link';
import { formatDate } from '@/lib/format';
import type { FollowedItem } from './queries';

export function FollowedList({ items }: { items: readonly FollowedItem[] }) {
  return (
    <ul className="divide-y divide-rule border-y border-rule">
      {items.map((i) => (
        <li key={i.id}>
          <Link href={`/companies/${encodeURIComponent(i.company.exchange)}/${encodeURIComponent(i.company.symbol)}`} className="block py-2.5 hover:bg-sunken">
            <span className="flex items-baseline justify-between gap-3"><span className="min-w-0 truncate font-semibold text-pen">{i.company.name}</span><time dateTime={i.date} className="shrink-0 text-[13px] text-ink-faint">{formatDate(i.date)}</time></span>
            <span className="block text-sm break-words text-ink-soft">{i.title}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
