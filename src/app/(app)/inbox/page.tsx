import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { EmptyState } from '@/components/data/notes';
import { PageHeader } from '@/components/shell/page-header';
import { TooManyViews } from '@/components/shell/too-many-views';
import { LinkButton } from '@/components/ui/button';
import { Pagination } from '@/components/ui/pagination';
import { SkeletonText } from '@/components/ui/skeleton';
import { FollowedList } from '@/features/inbox/followed-list';
import { InboxList } from '@/features/inbox/inbox-list';
import { reasonCharts } from '@/features/inbox/reason-charts';
import { countUnread, followedIds, INBOX_FILTERS, INBOX_PAGE, listNotifications, thesisReasons, upcomingResults, type InboxFilter } from '@/features/inbox/queries';
import { cn } from '@/lib/utils';
import { requireUser } from '@/server/auth/session';
import { tooManyViews } from '@/server/lib/rate-limit';

export const metadata: Metadata = { title: 'Inbox' };
const LABEL: Record<InboxFilter, string> = { all: 'All', theses: 'Theses', filings: 'Filings', results: 'Results', other: 'Other' };
type Query = { show?: string; unread?: string; page?: string };

export default async function InboxPage({ searchParams }: { searchParams: Promise<Query> }) {
  const [user, query] = await Promise.all([requireUser(), searchParams]);
  const wait = await tooManyViews(user.id);
  if (wait) return <TooManyViews title="Inbox" wait={wait} />;
  return (
    <>
      <PageHeader title="Inbox" description="What changed in your theses and the companies you follow. Nothing is emailed." actions={<LinkButton href="/portfolio/whats-new" variant="secondary" size="sm" prefetch={false}>What’s new</LinkButton>} />
      <Suspense key={JSON.stringify(query)} fallback={<SkeletonText lines={6} label="Loading your inbox" />}><Inbox userId={user.id} query={query} /></Suspense>
    </>
  );
}

async function Inbox({ userId, query }: { userId: string; query: Query }) {
  const filter: InboxFilter = query.show && Object.hasOwn(INBOX_FILTERS, query.show) ? (query.show as InboxFilter) : 'all';
  const unreadOnly = query.unread === '1';
  const page = Math.min(Math.max(Number.parseInt(query.page ?? '1', 10) || 1, 1), 500);
  const listed = listNotifications(userId, { filter, unreadOnly, page });
  const [{ rows, total }, unread, results, charts] = await Promise.all([listed, countUnread(userId), followedIds(userId).then((ids) => upcomingResults(ids)), reasonCharts(listed, thesisReasons(userId))]);
  const href = (over: { show?: InboxFilter; unread?: boolean; page?: number }) => {
    const p = new URLSearchParams();
    const show = over.show ?? filter, only = over.unread ?? unreadOnly;
    if (show !== 'all') p.set('show', show);
    if (only) p.set('unread', '1');
    if (over.page && over.page > 1) p.set('page', String(over.page));
    return `/inbox${p.size ? `?${p}` : ''}`;
  };
  const filtered = filter !== 'all' || unreadOnly;
  return (
      <div className="grid gap-x-10 gap-y-10 lg:grid-cols-[minmax(0,1fr)_17rem]">
        <div className="min-w-0">
          <nav aria-label="Filter the inbox" className="flex flex-wrap gap-x-5 border-b border-rule">
            {(Object.keys(LABEL) as InboxFilter[]).map((f) => <Link key={f} href={href({ show: f })} aria-current={f === filter || undefined} className={cn('inline-flex min-h-11 items-center border-b-2 border-transparent text-ink-soft hover:text-ink sm:min-h-9', f === filter && 'border-pen font-semibold text-ink')}>{LABEL[f]}</Link>)}
            <Link href={href({ unread: !unreadOnly })} className="ml-auto inline-flex min-h-11 items-center text-pen underline underline-offset-4 sm:min-h-9">{unreadOnly ? 'Show read too' : 'Only unread'}</Link>
          </nav>
          <h2 className="sr-only">Messages</h2>
          {rows.length > 0 ? <InboxList items={rows} unread={unread} charts={charts} /> : filtered ? (
            <p className="py-6 text-ink-soft">{unreadOnly ? 'Nothing unread here.' : 'Nothing of this kind yet.'} <Link href="/inbox" className="text-pen underline underline-offset-4">Show everything</Link></p>
          ) : (
            <EmptyState className="border-t-0" title="Nothing yet" action={<LinkButton href="/theses">Go to your theses</LinkButton>}>When a new result or filing makes one of your reasons weaker, breaks it or makes it hold again, we say so here. We also say when a company you follow files something new. What you check yourself is shown on the thesis, not here.</EmptyState>
          )}
          <Pagination className="mt-4" page={page} pageCount={Math.ceil(total / INBOX_PAGE)} hrefFor={(p) => href({ page: p })} label="Inbox pages" />
        </div>
        <aside aria-labelledby="results">
          <h2 id="results" className="text-xl">Upcoming results</h2>
          <div className="mt-2">{results.length > 0 ? <FollowedList items={results} /> : <p className="text-sm text-ink-soft">We hold no result dates for the companies you follow.</p>}</div>
        </aside>
      </div>
  );
}
