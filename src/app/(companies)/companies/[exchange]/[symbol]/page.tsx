import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense, type ReactNode } from 'react';
import { TradingViewChart } from '@/components/charts/trading-view-chart';
import { PageHeader } from '@/components/shell/page-header';
import { LinkButton } from '@/components/ui/button';
import { Skeleton, SkeletonText } from '@/components/ui/skeleton';
import { Basis, mergerNoteOf } from '@/features/company/basis';
import { BeforeAfter } from '@/features/company/before-after';
import { AllFigures, Financials } from '@/features/company/financials';
import { Documents, Events, FilingTimeline, Promises } from '@/features/company/lists';
import { shortName } from '@/features/company/name';
import { companyFigures, exploreSet, type CompanyFigures } from '@/features/company/page-data';
import { PeerBars } from '@/features/company/peers';
import { PriceAssumes } from '@/features/company/price-assumes';
import { instrumentBySymbol, isWatching, type ListedCompany } from '@/features/company/queries';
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
import { currentVisitor } from '@/server/auth/session';

type Props = { params: Promise<{ exchange: string; symbol: string }>; searchParams: Promise<{ compare?: string }> };
const decode = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
async function load(params: Props['params']): Promise<ListedCompany> {
  const { exchange, symbol } = await params;
  const company = await instrumentBySymbol(decode(exchange), decode(symbol));
  if (!company) notFound();
  return company;
}
const pathOf = (i: ListedCompany) => `/companies/${encodeURIComponent(i.exchange)}/${encodeURIComponent(i.symbol)}`;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const company = await load(params);
  const { name, symbol, exchange, coverage } = company;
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

/** The headings are sent at once and each part fills in when the figures are here. Said aloud once, not for every part. */
const Part = ({ spoken = false, children }: { spoken?: boolean; children: ReactNode }) => (
  <Suspense fallback={spoken ? <SkeletonText lines={6} label="Loading the figures" /> : <div aria-hidden className="space-y-3">{[0, 1, 2, 3].map((i) => <Skeleton key={i} />)}</div>}>{children}</Suspense>
);
type Figures = { figures: Promise<CompanyFigures> };

async function Watch({ me, userId, signIn }: { me: ListedCompany; userId: string | null; signIn: string }) {
  return <WatchButton instrumentId={me.id} watching={userId ? await isWatching(userId, me.id) : false} signInHref={userId ? null : signIn} />;
}
async function NoFigures({ me, figures, uploadHref, watch }: Figures & { me: ListedCompany; uploadHref: string; watch: ReactNode }) {
  const [{ company }, explore] = await Promise.all([figures, exploreSet(me.country)]);
  return <Uncovered company={company} uploadHref={uploadHref} watch={watch} explore={explore} />;
}
async function FlagCount({ figures }: Figures) { const n = (await figures).company.redFlags.length; return n ? ` (${n})` : null; }
async function Overview({ figures }: Figures) {
  const { company, annual, quarterly } = await figures;
  return (
    <>
      {company.about ? <p className="max-w-prose">{company.about.text}</p> : null}
      <LastTwelveMonths company={company} annual={annual} quarterly={quarterly} />
      <Tiles series={headlineTiles(company, annual)} />
      <Basis company={company} annual={annual} />
    </>
  );
}
async function Pictures({ figures }: Figures) { const { company, annual, quarterly } = await figures; return <Financials company={company} annual={annual} quarterly={quarterly} />; }
async function Flags({ figures }: Figures) { return <RedFlagDashboard company={(await figures).company} />; }
async function Changed({ figures, name, path, userId, asText }: Figures & { name: string; path: string; userId: string | null; asText: boolean }) {
  const [{ company, annual }, ready] = await Promise.all([figures, asText && userId ? aiReady(userId) : false]);
  return (
    <>
      <BeforeAfter company={company} name={name} annual={annual} />
      {asText ? <Suspense fallback={<SkeletonText className="mt-6" lines={5} label="Comparing the two reports" />}><TextChanges company={company} aiReady={ready} /></Suspense> : <TextChangesPrompt company={company} href={`${path}?compare=text`} />}
    </>
  );
}
async function Accounts({ figures, name }: Figures & { name: string }) {
  const { company, annual, quarterly } = await figures;
  return <><Statements company={company} name={name} annual={annual} quarterly={quarterly} /><div className="mt-8"><AllFigures company={company} /></div></>;
}
async function Reason({ figures, name }: Figures & { name: string }) { return <TryReason name={name} metrics={(await figures).company.metrics} />; }
async function Assumes({ figures }: Figures) {
  const { company, bars } = await figures;
  return company.quote ? <div className="mt-10"><h3 className="mb-3 text-2xl">What today’s price assumes</h3><PriceAssumes company={company} bars={bars} /></div> : null;
}
async function Peers({ figures, gated }: Figures & { gated: (href: string) => string }) {
  const { company, peers } = await figures;
  return <PeerBars set={peers} note={mergerNoteOf(company)} compareHref={gated(`/compare?ids=${peers.rows.slice(0, 5).map((r) => encodeURIComponent(r.instrument.id)).join(',')}`)} />;
}
async function Papers({ figures, name }: Figures & { name: string }) {
  const { company } = await figures;
  const today = new Date().toISOString().slice(0, 10);
  return (
    <>
      <FilingTimeline name={name} filings={company.filings} events={company.events} />
      <div className={`mt-8 grid grid-cols-[minmax(0,1fr)] gap-x-12 gap-y-8 ${company.events.length ? 'lg:grid-cols-[1.4fr_1fr]' : ''}`}>
        <div><h3 className="mb-2 text-xl">Documents</h3><Documents filings={company.filings} /></div>
        {company.events.length ? <div><h3 className="mb-2 text-xl">Dates</h3><Events events={company.events} today={today} /></div> : null}
      </div>
    </>
  );
}
async function Targets({ figures }: Figures) { return <Promises items={(await figures).company.guidance} />; }

export default async function CompanyPage({ params, searchParams }: Props) {
  // Only these are waited for before the page starts: who is reading, and whether there is such a company.
  const [me, query, { user }] = await Promise.all([load(params), searchParams, currentVisitor()]);
  const figures = companyFigures(me);
  // Every part that needs them reports a failure. Without this, one before the first part is drawn would end the process.
  figures.catch(() => undefined);
  const id = encodeURIComponent(me.id), path = pathOf(me), name = shortName(me), userId = user?.id ?? null;
  const gated = (href: string) => (user ? href : `/signup?callbackUrl=${encodeURIComponent(href)}`);
  const watch = <Suspense fallback={<span aria-hidden className="inline-block h-11 w-28" />}><Watch me={me} userId={userId} signIn={gated(path)} /></Suspense>;
  const place = [`${me.exchange} ${me.symbol}`, me.sector, me.country === 'IN' ? 'India' : 'United States'].filter(Boolean).join(' · ');

  if (!me.coverage) {
    return (
      <>
        <PageHeader title={me.name} description={place} />
        <Part spoken><NoFigures me={me} figures={figures} uploadHref={gated(`/documents?company=${id}`)} watch={watch} /></Part>
      </>
    );
  }
  const sections = [
    { id: 'overview', label: 'Overview' }, { id: 'financials', label: 'Financials' }, { id: 'flags', label: <>Red flags<Suspense fallback={null}><FlagCount figures={figures} /></Suspense></> }, { id: 'changed', label: 'What changed' }, { id: 'statements', label: 'Statements' },
    { id: 'reason', label: 'Try a reason' }, { id: 'price', label: 'Price' }, { id: 'peers', label: 'Peers' }, { id: 'documents', label: 'Documents' }, { id: 'promises', label: 'Promises' },
  ];
  return (
    <>
      <PageHeader className="mb-0 border-b-0" title={me.name} description={place} actions={<><LinkButton href={gated(`/ask?company=${id}`)}>Ask about this company</LinkButton>{watch}</>} />
      <SectionNav sections={sections} />
      <div className="mt-6 space-y-16 sm:space-y-20">
        <section id="overview" aria-labelledby="overview-title" className={`${ANCHOR} space-y-8`}>
          <h2 id="overview-title" className="sr-only">Overview</h2>
          <Part spoken><Overview figures={figures} /></Part>
        </section>
        <Section id="financials" title="The business in pictures" intro="Point at a chart, or tap it, to read any point on it. Every chart also has a table."><Part><Pictures figures={figures} /></Part></Section>
        <Section id="flags" title="Red flags"><Part><Flags figures={figures} /></Part></Section>
        <Section id="changed" title="What changed in a year"><Part><Changed figures={figures} name={name} path={path} userId={userId} asText={query.compare === 'text'} /></Part></Section>
        <Section id="statements" title="Statements" intro="The accounts as filed, newest period first."><Part><Accounts figures={figures} name={name} /></Part></Section>
        <Section id="reason" title="Would your reason have held?">
          <Part><Reason figures={figures} name={name} /></Part>
          <LinkButton className="mt-4" variant="secondary" href={gated(`/theses/new?company=${id}`)}>Write down why you own it</LinkButton>
        </Section>
        <Section id="price" title="Price">
          <TradingViewChart exchange={me.exchange} symbol={me.symbol} name={name} />
          <Suspense fallback={null}><Assumes figures={figures} /></Suspense>
        </Section>
        <Section id="peers" title={`${name} beside its peers`}><Part><Peers figures={figures} gated={gated} /></Part></Section>
        <Section id="documents" title="Documents and dates"><Part><Papers figures={figures} name={name} /></Part></Section>
        <Section id="promises" title="Promise tracker" intro="Targets management set in its own words, and whether they were met."><Part><Targets figures={figures} /></Part></Section>
      </div>
    </>
  );
}
