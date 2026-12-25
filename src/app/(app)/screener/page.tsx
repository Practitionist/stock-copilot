import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { EmptyState } from '@/components/data/notes';
import { PageHeader } from '@/components/shell/page-header';
import { TooManyViews } from '@/components/shell/too-many-views';
import { SkeletonText } from '@/components/ui/skeleton';
import { textLink } from '@/components/ui/styles';
import { ScreenBuilder } from '@/features/screener/builder';
import { HeatmapView } from '@/features/screener/heatmap-view';
import { axesFor, columnsFor, type Look } from '@/features/screener/look';
import { ChooseAxes } from '@/features/screener/measure-controls';
import { Results } from '@/features/screener/results';
import { ScatterView } from '@/features/screener/scatter-view';
import { Starters } from '@/features/screener/starters';
import { RESULTS_ID } from '@/features/screener/units';
import { ViewSwitch } from '@/features/screener/view-switch';
import { listSaved } from '@/features/screener/saved';
import { SaveScreen, SavedScreens } from '@/features/screener/saved-list';
import { lookFromParams, queryFromParams } from '@/features/screener/url';
import { Section } from '@/features/settings/parts';
import { currencyName, formatNumber } from '@/lib/format';
import { plural } from '@/lib/plural';
import { amountCurrency, METRIC_BY_KEY, type ScreenQuery } from '@/contracts';
import { requireUser } from '@/server/auth/session';
import { tooManyViews } from '@/server/lib/rate-limit';
import { db } from '@/server/db';
import { AppError } from '@/server/lib/errors';
import { conditionFigures, leftOutByCurrency, listSectors, type LeftOut, screenMatches, screenPage, type MatchRow, type PageCompany } from '@/server/screener';

export const metadata: Metadata = { title: 'Screener' };

export default async function ScreenerPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [user, params] = await Promise.all([requireUser(), searchParams]);
  const wait = await tooManyViews(user.id);
  if (wait) return <TooManyViews title="Screener" wait={wait} />;
  return (
    <>
      <PageHeader title="Screener" description="A match is a starting point for research, not a recommendation." />
      <Suspense fallback={<SkeletonText lines={7} label="Loading the screener" />}><Screener userId={user.id} params={params} /></Suspense>
    </>
  );
}

type Found = { view: 'list'; companies: PageCompany[]; total: number } | { view: 'matches'; rows: MatchRow[]; total: number } | { view: 'error'; error: string; total: 0 };
/** The list needs every year of a page of companies; the pictures need the latest year of every match. */
function search(query: ScreenQuery, look: Look): Promise<Found> {
  const { x, y } = axesFor(query, look);
  const found: Promise<Found> = look.view === 'list'
    ? screenPage(query, columnsFor(query, look)).then((r) => ({ view: 'list', ...r }))
    : screenMatches(query, look.view === 'scatter' ? [x, y] : columnsFor(query, look)).then((r) => ({ view: 'matches', ...r }));
  // A refusal is written for the reader. Anything else is a fault, and the error page says so.
  return found.catch((e: unknown) => { if (e instanceof AppError) return { view: 'error', error: e.message, total: 0 }; throw e; });
}

/** Names who is not in the list only because of the currency of the accounts. */
function OtherCurrency({ query, leftOut }: { query: ScreenQuery; leftOut: LeftOut }) {
  const { companies, total } = leftOut, amounts = amountCurrency(query);
  if (total === 0 || !amounts) return null;
  const names = companies.map((c) => `${c.name} (${currencyName(c.currency)})`).join(', ');
  return <p className="border-l-2 border-rule-strong pl-3 text-sm">Left out because {total === 1 ? 'its' : 'their'} accounts are not in {currencyName(amounts)}: {names}{total > companies.length ? ` and ${total - companies.length} more` : ''}. We compare an amount only with accounts in the same currency, and never convert. To see {total === 1 ? 'it' : 'them'}, change the unit of the amount.</p>;
}

function Companies({ query, look, found }: { query: ScreenQuery; look: Look; found: Found }) {
  if (found.view === 'error') return <><h2 className="text-2xl">Companies</h2><p role="alert" className="font-semibold text-down">{found.error}</p></>;
  if (found.total === 0) return <EmptyState title="No company matches">Loosen or remove a filter. A company is also left out when the figure a filter needs is not available.</EmptyState>;
  const { x, y } = axesFor(query, look);
  const measure = (key: string) => { const m = METRIC_BY_KEY.get(key)!; return { name: m.label, unit: m.unit, currency: amountCurrency(query) ?? 'INR' as const }; };
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-x-6 border-b border-rule">
        <div className="flex flex-wrap items-baseline gap-x-3 pb-1.5">
          <h2 className="text-2xl">Companies</h2>
          <p className="tabular text-sm text-ink-soft">{plural(found.total, 'company matches', 'companies match')}. Latest annual figures.</p>
        </div>
        <ViewSwitch query={query} look={look} />
      </div>
      {found.view === 'list' ? <Results query={query} look={look} columns={columnsFor(query, look)} companies={found.companies} total={found.total} />
        : look.view === 'heatmap' ? <HeatmapView query={query} look={look} columns={columnsFor(query, look)} rows={found.rows} total={found.total} />
          : (
            <>
              <ChooseAxes query={query} look={look} x={x} y={y} />
              <ScatterView key={`${x}|${y}`} x={measure(x)} y={measure(y)} points={found.rows.map((r) => ({ id: r.id, label: r.name, x: r.values[x], y: r.values[y], ...(query.country === 'ALL' ? { group: r.country === 'IN' ? 0 : 1 } : {}) }))}
                groups={query.country === 'ALL' ? [{ name: 'India' }, { name: 'United States' }] : undefined}
                note={found.total > found.rows.length ? `These are the first ${found.rows.length} of ${found.total} matches, by sector. Add a condition to see the rest.` : undefined} />
            </>
          )}
    </>
  );
}

async function Screener({ userId, params }: { userId: string; params: Record<string, string | string[] | undefined> }) {
  const query = queryFromParams(params);
  const look = lookFromParams(params);
  // Nothing is listed until asked for: an unfiltered list would read like a ranking.
  const run = params.run !== undefined || query.filters.length > 0;
  const [sectors, saved, covered, figures, result, leftOut] = await Promise.all([
    listSectors(query.country === 'ALL' ? undefined : query.country), listSaved(userId),
    db.instrument.groupBy({ by: ['country'], where: { coverage: true }, _count: true }),
    conditionFigures(query.filters.map((f) => f.metricKey)), run ? search(query, look) : null,
    // Extra help: the list opens without it.
    run ? leftOutByCurrency(query).catch(() => null) : null,
  ]);
  const count = (country: string) => formatNumber(covered.find((c) => c.country === country)?._count ?? 0, 0);
  return (
    <>
      <ScreenBuilder query={query} look={look} figures={figures} sectors={sectors} summary={result ? result.view === 'error' ? result.error : `${plural(result.total, 'company matches', 'companies match')}.` : null} />
      {result ? (
        <div id={RESULTS_ID} tabIndex={-1} aria-label="Companies found" role="region" className="mt-4 flex scroll-mt-16 flex-col gap-3 border-t border-rule pt-3 pb-8 outline-none">
          <Companies query={query} look={look} found={result} />
          {leftOut ? <OtherCurrency query={query} leftOut={leftOut} /> : null}
          <SaveScreen query={query} look={look} />
        </div>
      ) : <Starters country={query.country} />}
      <Section title="Saved screens" className="border-t"><SavedScreens screens={saved} /></Section>
      <details className="border-t border-rule">
        <summary className="flex min-h-11 cursor-pointer items-center font-semibold">Why is a company missing?</summary>
        <div className="max-w-prose space-y-2 pb-4 text-sm">
          <p>The screener only looks at companies whose financial statements we have loaded: {count('IN')} in India and {count('US')} in the United States right now.</p>
          <p>A company is also left out when the figure a filter needs is not available, or does not apply to it. Banks and lenders, for example, have no receivable days.</p>
          <p>You can still look any company up in the search bar. <Link href="/methodology" className={textLink}>How figures are calculated</Link>.</p>
        </div>
      </details>
    </>
  );
}
