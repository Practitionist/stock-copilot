import type { ReactNode } from 'react';
import { BRAND } from '@/lib/brand';
import { ChartFrame } from '@/components/charts/chart-frame';
import { LimitChart } from '@/components/charts/limit-chart';
import { seriesTable } from '@/components/charts/tables';
import { CitationMark } from '@/components/data/citation-mark';
import { LinkButton } from '@/components/ui/button';
import { Tabs, type TabItem } from '@/components/ui/tabs';
import type { Citation } from '@/contracts';
import { accountingOf } from '@/features/company/basis';
import { DepositChart, GrowthChart, MarginChart, type ChartInput } from '@/features/company/charts';
import { factFrom, lineMetric, metricOf, pick, valuesOf } from '@/features/company/figures';
import { shortName } from '@/features/company/name';
import { currencyName, formatByUnit } from '@/lib/format';
import type { StoryCompany } from './data';
import { depositStory, marginStory, salesStory } from './stories';

interface Told { text: string; citations: Citation[]; chart: ReactNode }
/** An example of what someone might write down. The limit is ours; whether it held comes from the figures. */
interface Example { metric: string; name: string; because: string; limit: number; step: number; pad: number }
const HEIGHT = 264;

const facts = (...list: (Citation | null)[]) => list.filter((c) => c !== null);
const TELL: Record<string, { example: Example; tell: (s: StoryCompany, i: ChartInput) => Told | null }> = {
  'NSE:HDFCBANK': {
    example: { metric: 'casa', name: 'Low-cost share of deposits', because: 'its low-cost deposits', limit: 40, step: 0.5, pad: 2 },
    tell: (s, i) => {
      const deposits = lineMetric(s.lines, 'deposits', 'Deposits', ''), casa = metricOf(s.metrics, 'casa');
      const total = pick([deposits], ['deposits'], 'ANNUAL'), share = pick(s.metrics, ['casa'], 'ANNUAL');
      const text = depositStory({ name: i.name, total: valuesOf(total, 'deposits'), share: valuesOf(share, 'casa'), periods: total.periods });
      const from = s.lines.at(-1)?.periodEnd;
      return text ? { text, citations: facts(factFrom(deposits, 'first', from, 'd0'), factFrom(deposits, 'last', from, 'd1'), factFrom(casa, 'first', from, 'c0'), factFrom(casa, 'last', from, 'c1')), chart: <DepositChart {...i} titleAs="Money customers keep with the bank" subtitleAs="At the end of each financial year" /> } : null;
    },
  },
  'NSE:INFY': {
    example: { metric: 'operating_margin', name: 'Operating margin', because: 'its margin', limit: 22, step: 0.5, pad: 2 },
    tell: (s, i) => {
      const c = pick(s.metrics, ['revenue', 'net_income'], 'ANNUAL'), [revenue, profit] = ['revenue', 'net_income'].map((k) => metricOf(s.metrics, k));
      const text = salesStory({ name: i.name, revenue: valuesOf(c, 'revenue'), profit: valuesOf(c, 'net_income'), periods: c.periods });
      return text ? { text, citations: facts(factFrom(revenue, 'first', undefined, 'r0'), factFrom(revenue, 'last', undefined, 'r1'), factFrom(profit, 'first', undefined, 'p0'), factFrom(profit, 'last', undefined, 'p1')), chart: <GrowthChart {...i} titleAs="What it sold, and what it kept" subtitleAs="Revenue and net profit by financial year" /> } : null;
    },
  },
  'NSE:DRREDDY': {
    example: { metric: 'operating_margin', name: 'Operating margin', because: 'what it keeps from each sale', limit: 20, step: 0.5, pad: 2 },
    tell: (s, i) => {
      const c = pick(s.metrics, ['operating_margin'], 'ANNUAL'), margin = metricOf(s.metrics, 'operating_margin');
      const text = marginStory({ name: i.name, margin: valuesOf(c, 'operating_margin'), label: 'operating margin', periods: c.periods });
      return text ? { text, citations: facts(factFrom(margin, 'first', undefined, 'm0'), factFrom(margin, 'last', undefined, 'm1')), chart: <MarginChart {...i} titleAs="What is left from each sale" subtitleAs="After direct costs, after running costs, and after everything" /> } : null;
    },
  },
  'NASDAQ:AAPL': {
    example: { metric: 'gross_margin', name: 'Gross margin', because: 'its gross margin', limit: 44, step: 0.5, pad: 2 },
    tell: (s, i) => {
      const c = pick(s.metrics, ['gross_margin'], 'ANNUAL'), gross = metricOf(s.metrics, 'gross_margin');
      const text = marginStory({ name: i.name, margin: valuesOf(c, 'gross_margin'), label: 'gross margin', periods: c.periods });
      return text ? { text, citations: facts(factFrom(gross, 'first', undefined, 'g0'), factFrom(gross, 'last', undefined, 'g1')), chart: <MarginChart {...i} titleAs="What is left from each sale" subtitleAs="After direct costs, after running costs, and after everything" /> } : null;
    },
  },
};

function ReasonChart({ s, name, e }: { s: StoryCompany; name: string; e: Example }) {
  const c = pick(s.metrics, [e.metric], 'ANNUAL'), series = c.series[0], definition = metricOf(s.metrics, e.metric)?.definition;
  const known = (series?.values ?? []).filter((v) => v !== null);
  if (!series || !definition || known.length < 3) return null;
  const min = Math.max(0, Math.floor((Math.min(...known) - e.pad) / e.step) * e.step), max = Math.ceil((Math.max(...known) + e.pad) / e.step) * e.step;
  return (
    <ChartFrame headingLevel={3} title={<>Say you bought it for {e.because}</>} subtitle={`Set your limit, for example ${formatByUnit(e.limit, definition.unit)}. Pull it up or down to see when the reason would break.`} source={c.source} table={seriesTable({ caption: `${name}, ${e.name.toLowerCase()}, yearly`, ...c, unit: definition.unit })}>
      <LimitChart label={`${name}, ${e.name.toLowerCase()} against a limit you set`} periods={c.periods} series={{ ...series, name: e.name }} unit={definition.unit} initial={{ value: Math.min(max, Math.max(min, e.limit)), holds: 'above', label: 'Your limit, for example' }} min={min} max={max} step={e.step} height={HEIGHT - 34} />
    </ChartFrame>
  );
}

function panel(s: StoryCompany): TabItem | null {
  const own = TELL[s.instrument.id];
  if (!own) return null;
  const name = shortName(s.instrument);
  const told = own.tell(s, { name, metrics: s.metrics, lines: s.lines, periodType: 'ANNUAL', height: HEIGHT, headingLevel: 3, mergerNote: s.mergerNote?.split(/(?<=\.) /)[0] });
  if (!told) return null;
  const rules = accountingOf(s.lines), money = s.lines[0]?.currency;
  return {
    value: s.instrument.id, label: name,
    content: (
      <div>
        <h2 className="text-2xl leading-snug sm:text-[1.75rem]">{told.text}{told.citations.map((c, k) => <CitationMark key={c.id} citation={c} n={k + 1} />)}</h2>
        <div className="mt-5 grid grid-cols-[minmax(0,1fr)] gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,1.12fr)_minmax(0,1fr)]">{told.chart}<ReasonChart s={s} name={name} e={own.example} /></div>
        <p className="mt-4 text-sm text-ink-soft">
          Real figures from filings, not samples. {rules ? `${name} also files accounts in the US under ${rules}${money && money !== s.instrument.currency ? `, in ${currencyName(money)}` : ''}, which can differ from its Indian ones. ` : ''}
          <a href={`/companies/${s.instrument.exchange}/${s.instrument.symbol}`} className="inline-flex min-h-6 items-center text-pen underline underline-offset-4">See everything we hold on {name}</a>
        </p>
      </div>
    ),
  };
}

export function Headline() {
  return (
    <div className="grid gap-x-12 gap-y-4 lg:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)] lg:items-end">
      <h1 className="text-[2.125rem] leading-[1.08] tracking-[-0.015em] sm:text-5xl xl:text-[3.75rem]">{BRAND.tagline}</h1>
      <div>
        <p className="text-ink-soft sm:text-lg">Check the numbers against the filings. Write down your reasons. Get told when one stops holding.</p>
        <LinkButton href="/signup" size="lg" className="mt-4">Create a free account</LinkButton>
      </div>
    </div>
  );
}

/** Null when no company has a story to tell, so the page can use its version without figures. */
export function heroTabs(stories: readonly StoryCompany[]): TabItem[] { return stories.flatMap((s) => panel(s) ?? []); }
export function Demo({ tabs }: { tabs: readonly TabItem[] }) {
  return <section aria-label="Try it on a real company" className="mt-7"><Tabs label="Choose a company" tabs={tabs} className="[&_[role=tab]]:px-3 [&_[role=tab]]:text-lg sm:[&_[role=tab]]:px-5 [&_[role=tab]:first-child]:pl-0" /></section>;
}
