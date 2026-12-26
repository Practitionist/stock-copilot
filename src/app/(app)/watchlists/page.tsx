import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { AsOf } from '@/components/data/as-of';
import { NotAvailable } from '@/components/data/not-available';
import { EmptyState } from '@/components/data/notes';
import { Money, Percent } from '@/components/data/numbers';
import { PageHeader } from '@/components/shell/page-header';
import { TooManyViews } from '@/components/shell/too-many-views';
import { LinkButton } from '@/components/ui/button';
import { SkeletonText } from '@/components/ui/skeleton';
import { textLink } from '@/components/ui/styles';
import { METRIC_BY_KEY } from '@/contracts';
import { companyHref } from '@/features/settings/links';
import { Section } from '@/features/settings/parts';
import { trendOf, type Trend } from '@/features/home/figures';
import { companyHistory } from '@/features/home/history';
import { TrendPair, TrendTable } from '@/features/home/trends';
import { AddCompany, ListSettings, NewList, RemoveCompany } from '@/features/watchlists/controls';
import { COMPARED } from '@/features/watchlists/compared';
import { applies, latestFacts, type CompanyFacts } from '@/features/watchlists/facts';
import { formatMetric, formatDate } from '@/lib/format';
import { requireUser } from '@/server/auth/session';
import { tooManyViews } from '@/server/lib/rate-limit';
import { listWatchlists, type WatchlistView } from '@/server/portfolio/watchlists';

export const metadata: Metadata = { title: 'Watchlists' };

function Company({ listId, listName, item, facts, trend }: { listId: string; listName: string; item: WatchlistView['items'][number]; facts: CompanyFacts; trend: Trend | null }) {
  const { instrument } = item;
  return (
    <li className="border-b border-rule py-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <Link href={companyHref(instrument)} prefetch={false} className={`font-semibold ${textLink}`}>{instrument.name}</Link>
          <span className="block text-[13px] text-ink-faint">{instrument.exchange} {instrument.symbol}</span>
        </div>
        <RemoveCompany listId={listId} instrumentId={instrument.id} label={`Remove ${instrument.name} from ${listName}`} />
      </div>
      {trend ? <p className="mb-2"><TrendPair name={instrument.name} trend={trend} /></p> : null}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-ink-soft">Last close</dt>
          <dd>
            {facts.quote ? (
              <>
                <Money value={facts.quote.price} currency={instrument.currency} digits={2} />{' '}
                {facts.quote.changePct === null ? null : <Percent value={facts.quote.changePct} tone />}
                <AsOf date={facts.quote.provenance.asOf} label="Close of" className="block" />
              </>
            ) : <NotAvailable reason={facts.quoteReason} />}
          </dd>
        </div>
        {COMPARED.map((key) => {
          const metric = METRIC_BY_KEY.get(key)!;
          const point = facts.points.find((p) => p.key === key);
          return (
            <div key={key}>
              <dt className="text-ink-soft">{metric.label}</dt>
              <dd>
                {!applies(key, instrument) ? <span className="text-ink-faint">Not applicable<span className="block text-[13px]">Not a measure for banks, lenders or insurers.</span></span> : point?.value == null ? <NotAvailable reason={point?.reason ?? 'Not in the filings we hold.'} /> : (
                  <><span className="tabular">{formatMetric(point, metric.unit)}</span><span className="block text-[13px] text-ink-faint">Year to {formatDate(point.periodEnd)}</span></>
                )}
              </dd>
            </div>
          );
        })}
      </dl>
      <Link href={`/theses/new?company=${encodeURIComponent(instrument.id)}`} prefetch={false} className={`inline-flex min-h-11 items-center text-sm ${textLink}`}>Write why you are watching it</Link>
    </li>
  );
}

export default async function WatchlistsPage() {
  const user = await requireUser();
  const wait = await tooManyViews(user.id);
  if (wait) return <TooManyViews title="Watchlists" wait={wait} />;
  return (
    <>
      <PageHeader title="Watchlists" description="Companies you are keeping an eye on, with the same latest reported figures for each." actions={<LinkButton href="/portfolio/whats-new" variant="secondary" size="sm" prefetch={false}>What’s new</LinkButton>} />
      <Suspense fallback={<SkeletonText lines={7} label="Loading your watchlists" />}><Lists userId={user.id} /></Suspense>
    </>
  );
}

async function Lists({ userId }: { userId: string }) {
  const lists = await listWatchlists(userId);
  const instruments = lists.flatMap((l) => l.items.map((i) => i.instrument));
  const [facts, history] = await Promise.all([latestFacts(instruments), companyHistory(instruments.filter((i) => i.coverage).map((i) => i.id))]);
  const trends = new Map([...history].map(([id, c]) => [id, trendOf(c.metrics)]));
  if (lists.length === 0) return <EmptyState title="No watchlists yet" action={<NewList primary />}>Make a list, for example “To read about”, then add companies to it.</EmptyState>;
  return (
    <>
      {lists.map((list) => (
        <Section key={list.id} id={`list-${list.id}`} title={list.name}>
          <div className="flex flex-wrap items-center justify-between gap-2"><AddCompany listId={list.id} listName={list.name} /><ListSettings listId={list.id} listName={list.name} /></div>
          {list.items.length === 0 ? <p className="text-ink-soft">No companies yet. Search above to add one.</p> : (
            <>
              <ul>{list.items.map((item) => <Company key={item.instrument.id} listId={list.id} listName={list.name} item={item} facts={facts.get(item.instrument.id)!} trend={trends.get(item.instrument.id) ?? null} />)}</ul>
              <TrendTable caption={`Revenue and net profit, ${list.name}`} companies={list.items.map((i) => ({ name: i.instrument.name, trend: trends.get(i.instrument.id) ?? null }))} />
            </>
          )}
        </Section>
      ))}
      <Section title="Another list"><NewList primary={false} /></Section>
    </>
  );
}
