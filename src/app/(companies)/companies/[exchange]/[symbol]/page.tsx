import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { Suspense, type ReactNode } from 'react';
import { TradingViewChart } from '@/components/charts/trading-view-chart';
import { PageHeader } from '@/components/shell/page-header';
import { LinkButton } from '@/components/ui/button';
import { SkeletonText } from '@/components/ui/skeleton';
import type { CompanyView } from '@/contracts';
import { Basis, mergerNoteOf } from '@/features/company/basis';
import { BeforeAfter } from '@/features/company/before-after';
import { AllFigures, Financials } from '@/features/company/financials';
import { Documents, Events, FilingTimeline, Promises } from '@/features/company/lists';
import { shortName } from '@/features/company/name';
import { exploreSet, peerSet } from '@/features/company/page-data';
import { PeerBars } from '@/features/company/peers';
import { PriceAssumes } from '@/features/company/price-assumes';
import { companyBySymbol, instrumentBySymbol, isWatching } from '@/features/company/queries';
import { RedFlagDashboard } from '@/features/company/red-flags';
import { SectionNav } from '@/features/company/section-nav';
import { headlineTiles, Tiles } from '@/features/company/tiles';
import { Statements } from '@/features/company/statements';
import { TryReason } from '@/features/company/try-reason';
import { LastTwelveMonths } from '@/features/company/twelve-months';
import { Uncovered } from '@/features/company/uncovered';
import { WatchButton } from '@/features/company/watch-button';
import { TextChanges, TextChangesPrompt } from '@/features/company/what-changed';
import { aiReady } from '@/features/thesis/queries';
import { getSessionUser } from '@/server/auth/session';
import { marketService } from '@/server/market';

type Props = { params: Promise<{ exchange: string; symbol: string }>; searchParams: Promise<{ compare?: string }> };
const decode = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
async function load(params: Props['params']) {
  const { exchange, symbol } = await params;
  const company = await companyBySymbol(decode(exchange), decode(symbol));
  if (!company) notFound();
  return company;
}
const pathOf = ({ instrument: i }: CompanyView) => `/companies/${encodeURIComponent(i.exchange)}/${encodeURIComponent(i.symbol)}`;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const company = await load(params);
  const { name, symbol, exchange, coverage } = company.instrument;
  const title = `${name} (${symbol})`;
  const description = coverage ? `${name} in charts: sales, profit, cash, debt and accounting checks, each with its source and date. A research tool, not advice.` : `${name} is listed on ${exchange}. We do not hold its figures yet. You can upload its annual report and ask about it.`;
  // Pages with nothing to read should not fill search results.
  return { title, description, alternates: { canonical: pathOf(company) }, openGraph: { title, description, type: 'website', url: pathOf(company) }, ...(coverage ? {} : { robots: { index: false, follow: true } }) };
}

const ANCHOR = 'scroll-mt-[calc(var(--under-header,0px)+4rem)]';
function Section({ id, title, intro, children }: { id: string; title: string; intro?: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className={ANCHOR}>
      <h2 id={`${id}-title`} className="text-3xl">{title}</h2>
      {intro ? <p className="mt-1 max-w-prose text-ink-soft">{intro}</p> : null}
      <div className="mt-6">{children}</div>
    </section>
  );
}

export default async function CompanyPage({ params, searchParams }: Props) {
  const [{ exchange, symbol }, query, user] = await Promise.all([params, searchParams, headers().then(getSessionUser).catch(() => null)]);
  const ref = await instrumentBySymbol(decode(exchange), decode(symbol));
  if (!ref) notFound();
  // Each round trip to the database costs time, so everything that needs only the company's id starts together.
  const own = <T,>(work: () => Promise<T>, none: T): Promise<T> => (ref.coverage ? work() : Promise.resolve(none));
  const [company, watching, annual, quarterly, peers, explore, canExplain] = await Promise.all([
    load(params), user ? isWatching(user.id, ref.id) : false,
    own(() => marketService.getStatementLines(ref.id, { limit: 8 }), []), own(() => marketService.getStatementLines(ref.id, { periodType: 'QUARTER', limit: 13 }), []), own(() => peerSet(ref), null),
    ref.coverage ? [] : exploreSet(ref.country), user && query.compare === 'text' ? aiReady(user.id) : false,
  ]);
  const { instrument, quote } = company;
  const id = encodeURIComponent(instrument.id);
  const path = pathOf(company);
  const name = shortName(instrument);
  const gated = (href: string) => (user ? href : `/signup?callbackUrl=${encodeURIComponent(href)}`);
  const watch = <WatchButton instrumentId={instrument.id} watching={watching} signInHref={user ? null : gated(path)} />;
  const place = [`${instrument.exchange} ${instrument.symbol}`, instrument.sector, instrument.country === 'IN' ? 'India' : 'United States'].filter(Boolean).join(' · ');

  if (!instrument.coverage || !peers) {
    return (
      <>
        <PageHeader title={instrument.name} description={place} />
        <Uncovered company={company} uploadHref={gated(`/documents?company=${id}`)} watch={watch} explore={explore} />
      </>
    );
  }

  const bars = quote ? await marketService.getBars(instrument.id, 365) : [];
  const today = new Date().toISOString().slice(0, 10);
  const sections = [
    { id: 'overview', label: 'Overview' }, { id: 'financials', label: 'Financials' }, { id: 'flags', label: `Red flags${company.redFlags.length ? ` (${company.redFlags.length})` : ''}` }, { id: 'changed', label: 'What changed' }, { id: 'statements', label: 'Statements' },
    { id: 'reason', label: 'Try a reason' }, { id: 'price', label: 'Price' }, { id: 'peers', label: 'Peers' }, { id: 'documents', label: 'Documents' }, { id: 'promises', label: 'Promises' },
  ];
  return (
    <>
      <PageHeader className="mb-0 border-b-0" title={instrument.name} description={place} actions={<><LinkButton href={gated(`/ask?company=${id}`)}>Ask about this company</LinkButton>{watch}</>} />
      <SectionNav sections={sections} />
      <div className="mt-6 space-y-16 sm:space-y-20">
        <section id="overview" aria-labelledby="overview-title" className={`${ANCHOR} space-y-8`}>
          <h2 id="overview-title" className="sr-only">Overview</h2>
          {company.about ? <p className="max-w-prose">{company.about.text}</p> : null}
          <LastTwelveMonths company={company} annual={annual} quarterly={quarterly} />
          <Tiles series={headlineTiles(company, annual)} />
          <Basis company={company} annual={annual} />
        </section>
        <Section id="financials" title="The business in pictures" intro="Point at a chart, or tap it, to read any point on it. Every chart also has a table."><Financials company={company} annual={annual} quarterly={quarterly} /></Section>
        <Section id="flags" title="Red flags"><RedFlagDashboard company={company} /></Section>
        <Section id="changed" title="What changed in a year">
          <BeforeAfter company={company} name={name} annual={annual} />
          {query.compare === 'text' ? <Suspense fallback={<SkeletonText className="mt-6" lines={5} label="Comparing the two reports" />}><TextChanges company={company} aiReady={canExplain} /></Suspense> : <TextChangesPrompt company={company} href={`${path}?compare=text`} />}
        </Section>
        <Section id="statements" title="Statements" intro="The accounts as filed, newest period first.">
          <Statements company={company} name={name} annual={annual} quarterly={quarterly} />
          <div className="mt-8"><AllFigures company={company} /></div>
        </Section>
        <Section id="reason" title="Would your reason have held?">
          <TryReason name={name} metrics={company.metrics} />
          <LinkButton className="mt-4" variant="secondary" href={gated(`/theses/new?company=${id}`)}>Write down why you own it</LinkButton>
        </Section>
        <Section id="price" title="Price">
          <TradingViewChart exchange={instrument.exchange} symbol={instrument.symbol} name={name} />
          {quote ? <div className="mt-10"><h3 className="mb-3 text-2xl">What today’s price assumes</h3><PriceAssumes company={company} bars={bars} /></div> : null}
        </Section>
        <Section id="peers" title={`${name} beside its peers`}><PeerBars set={peers} note={mergerNoteOf(company)} compareHref={gated(`/compare?ids=${peers.rows.slice(0, 5).map((r) => encodeURIComponent(r.instrument.id)).join(',')}`)} /></Section>
        <Section id="documents" title="Documents and dates">
          <FilingTimeline name={name} filings={company.filings} events={company.events} />
          <div className={`mt-8 grid grid-cols-[minmax(0,1fr)] gap-x-12 gap-y-8 ${company.events.length ? 'lg:grid-cols-[1.4fr_1fr]' : ''}`}>
            <div><h3 className="mb-2 text-xl">Documents</h3><Documents filings={company.filings} /></div>
            {company.events.length ? <div><h3 className="mb-2 text-xl">Dates</h3><Events events={company.events} today={today} /></div> : null}
          </div>
        </Section>
        <Section id="promises" title="Promise tracker" intro="Targets management set in its own words, and whether they were met."><Promises items={company.guidance} /></Section>
      </div>
    </>
  );
}
