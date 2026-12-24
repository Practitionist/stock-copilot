import Link from 'next/link';
import type { ScreenQuery } from '@/contracts';
import { cn } from '@/lib/utils';
import { VIEWS, type Look, type ScreenView } from './look';
import { hrefForQuery } from './url';

/** The same results three ways. Each is an address, so Back, bookmarks and saved screens keep it. */
export function ViewSwitch({ query, look }: { query: ScreenQuery; look: Look }) {
  return (
    <nav aria-label="How to show the companies" className="flex">
      {(Object.keys(VIEWS) as ScreenView[]).map((view) => (
        <Link key={view} href={hrefForQuery({ ...query, page: 1 }, { ...look, view })} scroll={false} aria-current={look.view === view ? 'page' : undefined}
          className={cn('-mb-px inline-flex min-h-11 items-center border-b-2 border-transparent px-4 text-ink-soft first:pl-0 hover:text-ink', look.view === view && 'border-pen font-semibold text-ink')}>{VIEWS[view]}</Link>
      ))}
    </nav>
  );
}
