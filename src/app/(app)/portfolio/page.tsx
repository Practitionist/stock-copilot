import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { EmptyState } from '@/components/data/notes';
import { PageHeader } from '@/components/shell/page-header';
import { TooManyViews } from '@/components/shell/too-many-views';
import { buttonClasses } from '@/components/ui/button';
import { SkeletonText } from '@/components/ui/skeleton';
import type { PortfolioView } from '@/contracts';
import { trendOf } from '@/features/home/figures';
import { companyHistory } from '@/features/home/history';
import { AddHolding } from '@/features/portfolio/add-holding';
import { Holdings } from '@/features/portfolio/holdings';
import { HoldingsMaps } from '@/features/portfolio/holdings-map';
import { ImportHoldings } from '@/features/portfolio/import';
import { EditPortfolio, NewPortfolio } from '@/features/portfolio/manage';
import { holdingMaps } from '@/features/portfolio/spread';
import { Summary } from '@/features/portfolio/summary';
import { Section } from '@/features/settings/parts';
import { WhatsNewLine } from '@/features/whats-new/line';
import { requireUser } from '@/server/auth/session';
import { tooManyViews } from '@/server/lib/rate-limit';
import { getPortfolio, listPortfolios } from '@/server/portfolio';

export const metadata: Metadata = { title: 'Portfolio' };

interface Loaded { list: Awaited<ReturnType<typeof listPortfolios>>; portfolio: PortfolioView | null }
async function load(userId: string, wanted: string | undefined): Promise<Loaded> {
  const list = await listPortfolios(userId);
  const chosen = list.find((x) => x.id === wanted) ?? list[0];
  return { list, portfolio: chosen ? await getPortfolio(userId, chosen.id) : null };
}

export default async function PortfolioPage({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  const [user, { p }] = await Promise.all([requireUser(), searchParams]);
  const wait = await tooManyViews(user.id);
  if (wait) return <TooManyViews title="Portfolio" wait={wait} />;
  const loading = load(user.id, p);
  return (
    <>
      <PageHeader title="Portfolio" description="What you own, what you paid for it, and whether you wrote down why. No advice on what to do with it."
        actions={<Suspense fallback={null}><AddAction loading={loading} /></Suspense>} />
      <Suspense fallback={<p className="mb-6 border-l-2 border-rule pl-3 text-ink-soft">Looking for what is new…</p>}><WhatsNewLine userId={user.id} /></Suspense>
      <Suspense fallback={<SkeletonText lines={7} label="Loading your portfolio" />}><Portfolio loading={loading} /></Suspense>
    </>
  );
}
async function AddAction({ loading }: { loading: Promise<Loaded> }) {
  const { portfolio } = await loading;
  return portfolio && portfolio.holdings.length > 0 ? <AddHolding portfolioId={portfolio.id} /> : null;
}

async function Portfolio({ loading }: { loading: Promise<Loaded> }) {
  const { list, portfolio } = await loading;
  const empty = !portfolio || portfolio.holdings.length === 0;
  const history = await companyHistory(portfolio?.holdings.filter((h) => h.instrument.coverage).map((h) => h.instrument.id) ?? []);
  const trends = new Map([...history].map(([id, c]) => [id, trendOf(c.metrics)]));
  return (
    <>
      {portfolio ? (
        <div className="mb-6 flex flex-wrap items-center gap-2">
          {list.length > 1 ? (
            <nav aria-label="Portfolios" className="flex flex-wrap gap-2">
              {list.map((x) => <Link key={x.id} href={`/portfolio?p=${x.id}`} aria-current={x.id === portfolio.id ? 'page' : undefined} className={buttonClasses('secondary', 'sm', x.id === portfolio.id ? 'border-pen bg-pen-wash' : '')}>{x.name}</Link>)}
            </nav>
          ) : <p className="mr-2 font-semibold">{portfolio.name}</p>}
          <EditPortfolio key={portfolio.id} id={portfolio.id} name={portfolio.name} />
          <NewPortfolio />
        </div>
      ) : null}
      {empty ? (
        <>
          <EmptyState title={portfolio ? 'No holdings yet' : 'Add what you own'} action={portfolio ? <AddHolding portfolioId={portfolio.id} label="Add one by hand" variant="secondary" /> : null}>
            Import a holdings file from your broker below{portfolio ? ', or add companies one at a time' : ''}. You then see them as a map by sector, with how each business did. We never ask for your broker password.
          </EmptyState>
          <Section title="Import holdings" className="mt-6"><ImportHoldings key={portfolio?.id ?? 'new'} defaultName={portfolio?.name ?? 'My portfolio'} primary /></Section>
        </>
      ) : (
        <>
          <Section title="Summary" className="pt-0"><Summary portfolio={portfolio} /></Section>
          <Section title="How it is spread"><HoldingsMaps maps={holdingMaps(portfolio)} /></Section>
          <Section id="holdings" title="Holdings"><Holdings portfolio={portfolio} trends={trends} /></Section>
          <Section title="Import holdings" description="From another broker, or a newer file from the same one. You see what changes before anything is saved."><ImportHoldings key={portfolio.id} defaultName={portfolio.name} primary={false} /></Section>
        </>
      )}
    </>
  );
}
