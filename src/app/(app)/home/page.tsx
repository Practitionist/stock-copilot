import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense, type ReactNode } from 'react';
import { PageHeader } from '@/components/shell/page-header';
import { LinkButton } from '@/components/ui/button';
import { SkeletonText } from '@/components/ui/skeleton';
import { textLink } from '@/components/ui/styles';
import type { ThesisView } from '@/contracts';
import { ConversationList } from '@/features/copilot/conversation-list';
import { Attention } from '@/features/home/attention';
import { FirstSteps } from '@/features/home/first-steps';
import { FollowedRows } from '@/features/home/followed-rows';
import { companyHistory } from '@/features/home/history';
import { FollowedList } from '@/features/inbox/followed-list';
import { countUnread, followedIds, recentFilings, upcomingResults } from '@/features/inbox/queries';
import { ThesisList } from '@/features/thesis/thesis-list';
import { listConversations } from '@/server/ai';
import { requireUser } from '@/server/auth/session';
import { listTheses } from '@/server/thesis';

export const metadata: Metadata = { title: 'Home' };

function Block({ id, title, children, more }: { id: string; title: string; children: ReactNode; more?: { href: string; text: string } }) {
  return (
    <section aria-labelledby={id}>
      <div className="mb-2 flex items-baseline justify-between gap-3"><h2 id={id} className="text-xl">{title}</h2>{more ? <Link href={more.href} className={`${textLink} inline-flex min-h-11 items-center text-sm sm:min-h-0`}>{more.text}</Link> : null}</div>
      {children}
    </section>
  );
}

/** The heading is sent before anything is looked up. */
export default async function HomePage() {
  const user = await requireUser();
  const theses = listTheses(user.id);
  return (
    <>
      <PageHeader title="Home" actions={<Suspense fallback={null}><AskLink theses={theses} /></Suspense>} />
      <Suspense fallback={<SkeletonText lines={7} label="Loading your home page" />}><HomeContent userId={user.id} theses={theses} /></Suspense>
    </>
  );
}
/** Someone new has one thing to do first, and it is in the page. */
const AskLink = async ({ theses }: { theses: Promise<ThesisView[]> }) => ((await theses).length > 0 ? <LinkButton href="/ask">Ask a question</LinkButton> : null);

/** Rows past this many are on the watchlists and portfolio screens. */
const ROWS = 12;
async function HomeContent({ userId, theses: loading }: { userId: string; theses: Promise<ThesisView[]> }) {
  const [theses, conversations, followed, unread] = await Promise.all([loading, listConversations(userId, 5), followedIds(userId), countUnread(userId)]);
  const changed = theses.filter((t) => t.status === 'BROKEN' || t.status === 'WATCH');
  const steady = theses.filter((t) => t.status !== 'BROKEN' && t.status !== 'WATCH');
  // Companies whose reasons changed come first, so their charts always have figures.
  const shown = [...new Set([...changed.map((t) => t.instrument.id), ...followed])].slice(0, ROWS);
  const measures = changed.flatMap((t) => t.claims.flatMap((c) => c.metricKey ?? []));
  const [filings, results, history] = await Promise.all([recentFilings(followed), upcomingResults(followed, 5), companyHistory(shown, measures)]);
  const companies = shown.flatMap((id) => history.get(id) ?? []);
  const newFilings = filings.length > 0 ? <Block id="new" title="New from companies you follow" more={{ href: '/watchlists', text: 'Watchlists' }}><FollowedList items={filings} /></Block> : null;
  const rows = companies.length > 0 ? (
    <Block id="companies" title="Companies you follow" more={followed.length > companies.length ? { href: '/watchlists', text: `${followed.length - companies.length} more on your watchlists and portfolio` } : undefined}>
      <FollowedRows companies={companies} theses={theses} />
    </Block>
  ) : null;

  if (theses.length === 0) {
    return (
      <div className="space-y-10">
        <FirstSteps first={companies[0]?.instrument} followed={followed} />
        {newFilings}
        {rows}
        <ConversationList conversations={conversations} />
      </div>
    );
  }
  return (
      <div className="space-y-10">
        <Block id="attention" title="What needs your attention" more={unread > 0 ? { href: '/inbox?unread=1', text: `${unread} unread in your inbox` } : undefined}>
          {changed.length > 0 ? <Attention theses={changed} history={history} /> : <p className="border-y border-rule py-3 text-ink-soft">{steady.some((t) => t.status === 'INTACT') ? 'Nothing right now. The reasons we could check still hold.' : 'Nothing right now. Your reasons have not been checked against a result yet.'}</p>}
        </Block>
        {newFilings}
        {rows}
        {steady.length > 0 ? <Block id="theses" title={changed.length > 0 ? 'Your other theses' : 'Your theses'} more={{ href: '/theses', text: 'All theses' }}><ThesisList theses={steady.slice(0, 5)} /></Block> : null}
        {results.length > 0 ? <Block id="results" title="Upcoming results"><FollowedList items={results} /></Block> : null}
        <ConversationList conversations={conversations} />
      </div>
  );
}
