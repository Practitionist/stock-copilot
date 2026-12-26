import type { Metadata } from 'next';
import Link from 'next/link';
import { EmptyState } from '@/components/data/notes';
import { PageHeader } from '@/components/shell/page-header';
import { LinkButton } from '@/components/ui/button';
import { Pagination } from '@/components/ui/pagination';
import { textLink } from '@/components/ui/styles';
import { CompanyIndex, CompanyList } from '@/features/browse/company-index';
import { SearchAndFilters } from '@/features/browse/filters';
import { browse, type Browse } from '@/features/browse/queries';
import { SectorView } from '@/features/browse/sector-view';
import { hrefFor, parseView, type Query, type View } from '@/features/browse/view';
import { BROWSE_PAGE } from '@/features/company/queries';
import { isinNote } from '@/lib/isin';
import { formatNumber } from '@/lib/format';

export const metadata: Metadata = { title: 'Companies', description: 'Search listed companies in India and the United States, and see which ones we hold reported figures for.', alternates: { canonical: '/companies' } };

function coverageLine(counts: Browse['counts']): string {
  if (!counts) return 'Listed companies in India and the United States.';
  const have = counts.IN.withData + counts.US.withData;
  const without = counts.IN.listed + counts.US.listed - have;
  return `We hold figures for ${formatNumber(have)} companies so far (${formatNumber(counts.IN.withData)} in India, ${formatNumber(counts.US.withData)} in the United States). Another ${formatNumber(without)} listed companies have none yet; you can upload a report for any of them.`;
}

function Uncovered({ view, counts }: { view: View; counts: NonNullable<Browse['counts']> }) {
  const markets: ('IN' | 'US')[] = view.market ? [view.market] : ['IN', 'US'];
  const without = markets.reduce((n, m) => n + counts[m].listed - counts[m].withData, 0);
  if (without <= 0) return null;
  return (
    <aside aria-labelledby="uncovered" className="panel mt-12 p-5">
      <h2 id="uncovered" className="text-xl">{formatNumber(without)} more listed companies, without figures yet</h2>
      <p className="mt-1 max-w-prose text-ink-soft">Figures for most of India need a data licence we do not have yet. Each company still has a page, and you can upload its annual report there.</p>
      <p className="mt-2"><Link href={hrefFor({ ...view, withData: false, page: 1 })} className={`${textLink} inline-flex min-h-11 items-center`}>Browse the full list</Link></p>
    </aside>
  );
}

export default async function CompaniesPage({ searchParams }: { searchParams: Promise<Query> }) {
  const view = parseView(await searchParams);
  const { rows, total, counts, failed } = await browse(view);
  const covered = view.withData && !view.q;
  const found = total === 30 ? 'The 30 closest matches' : `${total} ${total === 1 ? 'match' : 'matches'}`;

  return (
    <>
      <PageHeader title="Companies" description={coverageLine(counts)} />
      <SearchAndFilters view={view} />
      {view.q && !failed && total > 0 ? <p role="status" className="mt-4 text-ink-soft">{found} for “{view.q}”. <Link href={hrefFor({ ...view, q: '', page: 1 })} className={textLink}>Clear search</Link></p> : null}

      <h2 className="sr-only">{view.q ? 'Results' : covered ? 'Companies with figures' : 'Every listed company'}</h2>
      {failed ? (
        <EmptyState className="mt-6" title="The company list could not be loaded" action={<LinkButton href={hrefFor(view)} variant="secondary">Try again</LinkButton>}>Nothing is wrong on your side. Try again in a moment.</EmptyState>
      ) : rows.length === 0 ? (
        <EmptyState className="mt-4 border-t-0" title={view.q ? `No company matches “${view.q}”` : 'No companies with figures here yet'}
          action={<LinkButton href={view.q ? '/companies' : hrefFor({ ...view, withData: false, page: 1 })} variant="secondary">{view.q ? 'Clear search' : 'Show every listed company'}</LinkButton>}>
          {view.q ? isinNote(view.q) ?? 'Check the spelling, or try the exchange symbol.' : 'Figures for this market need a data licence we do not have yet. You can open any listed company and upload its annual report.'}
        </EmptyState>
      ) : <div className="mt-6">{covered ? <CompanyIndex rows={rows} /> : <CompanyList rows={rows} />}</div>}

      {view.q || failed ? null : <Pagination className="mt-6" page={view.page} pageCount={Math.ceil(total / BROWSE_PAGE)} hrefFor={(page) => hrefFor({ ...view, page })} label="Pages of companies" />}
      {covered && !failed ? <SectorView rows={rows} /> : null}
      {covered && counts && !view.banks ? <Uncovered view={view} counts={counts} /> : null}
    </>
  );
}
