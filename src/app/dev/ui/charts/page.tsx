import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { BarSeries } from '@/components/charts/bar-series';
import { ChartFrame, ChartFrameSkeleton } from '@/components/charts/chart-frame';
import { Combo } from '@/components/charts/combo';
import { CompareBar } from '@/components/charts/compare-bar';
import { Dial, DIAL_SCALES } from '@/components/charts/dial';
import { fromMetrics } from '@/components/charts/from-metrics';
import { Heatmap } from '@/components/charts/heatmap';
import { LimitChart } from '@/components/charts/limit-chart';
import { LineArea } from '@/components/charts/line-area';
import { MetricTile, metricTile } from '@/components/charts/metric-tile';
import { buildFlow, flowInput, MoneyFlow } from '@/components/charts/money-flow';
import { eventsTable, flowTable, gridTable, partsTable, seriesTable } from '@/components/charts/tables';
import { Timeline, type TimelineEvent } from '@/components/charts/timeline';
import { TradingViewChart } from '@/components/charts/trading-view-chart';
import { SegmentBar } from '@/components/charts/segment-bar';
import { ThemeToggle } from '@/components/shell/theme-toggle';
import type { CompanyView, MetricSeries, StatementLines } from '@/contracts';
import { formatPeriod } from '@/lib/format';
import { marketService } from '@/server/market';
import { EdgeCases } from './edge-cases';

export const metadata: Metadata = { title: 'Charts', robots: { index: false } };
export const dynamic = 'force-dynamic';

const metric = (c: CompanyView, key: string): MetricSeries => c.metrics.find((m) => m.definition.key === key)!;
const pick = (c: CompanyView, keys: string[], limit?: number) => fromMetrics({ series: c.metrics, keys, periodType: 'ANNUAL', limit, colors: { revenue: 1, net_income: 2, ocf: 3, fcf: 3, gross_margin: 4, operating_margin: 1, net_margin: 2, roe: 1 } });

function Flow({ company, lines }: { company: CompanyView; lines: StatementLines | undefined }) {
  if (!lines) return null;
  const built = buildFlow(flowInput(lines.values));
  const currency = lines.currency === 'USD' ? 'USD' : 'INR';
  const name = company.instrument.name;
  const title = `Where ${name}’s sales went`;
  const caption = `${name}, sales to profit, year to ${formatPeriod(lines.periodEnd)}`;
  const source = { name: lines.provenance.source, url: lines.provenance.sourceUrl, asOf: lines.periodEnd };
  if ('reason' in built) return <ChartFrame title={title} table={{ caption, columns: [], rows: [] }} source={source} empty={built.reason}>{null}</ChartFrame>;
  return <ChartFrame title={title} subtitle={`Year to ${formatPeriod(lines.periodEnd)}. Thickness is the amount.`} table={flowTable(caption, built.flow, currency)} source={source} note={built.flow.notes.join(' ') || undefined}><MoneyFlow label={caption} flow={built.flow} currency={currency} /></ChartFrame>;
}

export default async function ChartsPage() {
  if (process.env.NODE_ENV === 'production') notFound();
  const [apple, bank, appleLines, bankLines] = await Promise.all([
    marketService.getCompany('NASDAQ:AAPL'), marketService.getCompany('NYSE:JPM'), marketService.getStatementLines('NASDAQ:AAPL', { limit: 8 }), marketService.getStatementLines('NYSE:JPM', { limit: 8 }),
  ]);
  if (!apple || !bank) return <main id="main" className="p-8">Seed the database first: Apple and JPMorgan are missing.</main>;
  const sales = pick(apple, ['revenue', 'net_income']);
  const margins = pick(apple, ['gross_margin', 'operating_margin', 'net_margin']);
  const cash = pick(apple, ['net_income', 'ocf']);
  const cover = pick(apple, ['interest_cover']);
  const bankSales = pick(bank, ['revenue', 'net_income']);
  const roe = pick(bank, ['roe']);
  const quarters = fromMetrics({ series: apple.metrics, keys: ['revenue'], periodType: 'QUARTER', limit: 21 });
  const op = pick(apple, ['operating_margin']);
  const usd = 'USD' as const;
  const costs = [...appleLines].reverse().slice(-6);
  const costPeriods = costs.map((l) => ({ label: `Year to ${formatPeriod(l.periodEnd)}`, short: l.periodEnd.slice(0, 4) }));
  const costSeries = ([['costOfRevenue', 'Cost of sales', 2], ['operatingExpenses', 'Running costs', 4], ['ebit', 'Operating profit', 3]] as const).map(([k, name, color]) => ({ id: k, name, color, values: costs.map((l) => l.values[k]) }));
  const growthKeys = ['revenue_growth_yoy', 'profit_growth_yoy'];
  const growth = fromMetrics({ series: apple.metrics, keys: growthKeys, periodType: 'ANNUAL', limit: 6 });
  const bankGrowth = fromMetrics({ series: bank.metrics, keys: growthKeys, periodType: 'ANNUAL', limit: 6 });
  const heatRows = [...growth.series.map((s) => ({ label: `Apple, ${s.name.replace(' (YoY)', '').toLowerCase()}`, values: s.values, reasons: s.reasons }))];
  const bankRows = [...bankGrowth.series.map((s) => ({ label: `JPMorgan, ${s.name.replace(' (YoY)', '').toLowerCase()}`, values: s.values, reasons: s.reasons }))];
  const newest = appleLines[0]!;
  const debt = newest.values.longTermDebt;
  const funding = [
    { name: 'Shareholders’ money', value: newest.values.shareholdersEquity, color: 3 as const }, { name: 'Long-term debt', value: debt, color: 2 as const },
    { name: 'Everything else owed', value: newest.values.totalLiabilities != null && debt != null ? newest.values.totalLiabilities - debt : null, color: 4 as const },
  ];
  const filings: TimelineEvent[] = apple.filings.filter((f) => f.filedAt).slice(0, 14).map((f) => ({ id: f.id, date: f.filedAt!.slice(0, 10), title: f.title.split(',')[0]!, status: 'Filed', tone: 'mute' }));
  const value = (key: string) => metric(apple, key).latest;
  const wide = 'lg:col-span-2';

  return (
    <main id="main" className="isolate mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <div className="flex items-center justify-between"><h1 className="text-3xl">Charts</h1><ThemeToggle /></div>
      <p className="mb-8 max-w-prose text-ink-soft">Development only. The first part uses Apple’s and JPMorgan’s reported figures from the database. Shapes that need other data follow, each marked as an example.</p>

      <h2 className="mb-5 text-2xl">Reported figures</h2>
      <div className="mb-12 grid grid-cols-2 gap-x-5 gap-y-7 lg:grid-cols-4 lg:gap-x-8">
        <MetricTile {...metricTile(metric(apple, 'revenue'), 1)} /><MetricTile {...metricTile(metric(apple, 'net_income'), 2)} />
        <MetricTile {...metricTile(metric(apple, 'fcf'), 3)} /><MetricTile {...metricTile(metric(apple, 'pe'), 4)} />
      </div>
      <div className="grid gap-x-12 gap-y-14 lg:grid-cols-2">
        <ChartFrame className={wide} title="Apple’s sales passed $400 billion, and profit grew faster" subtitle="Revenue and net profit by financial year" source={sales.source} table={seriesTable({ caption: 'Apple revenue and net profit', ...sales, unit: 'currency', currency: usd })}>
          <BarSeries label="Apple revenue and net profit by year" {...sales} unit="currency" currency={usd} height={320} />
        </ChartFrame>
        <div className={wide}><Flow company={apple} lines={appleLines[0]} /></div>
        <ChartFrame title="Apple keeps more of each sale than it did" subtitle="Margins, share of sales" source={margins.source} table={seriesTable({ caption: 'Apple margins', ...margins, unit: 'percent' })}>
          <LineArea label="Apple margins by year" {...margins} unit="percent" height={300} />
        </ChartFrame>
        <ChartFrame title="Did profit arrive as cash?" subtitle="Net profit beside cash from operations" source={cash.source} table={seriesTable({ caption: 'Apple profit and cash', ...cash, unit: 'currency', currency: usd })}>
          <Combo label="Apple net profit and cash from operations" periods={cash.periods} bars={[cash.series[0]!]} line={cash.series[1]!} unit="currency" currency={usd} height={300} />
        </ChartFrame>
        <ChartFrame className={wide} title="Would “operating margin stays above 28%” have held?" subtitle="Apple’s operating margin against a limit you set" source={op.source} table={seriesTable({ caption: 'Apple operating margin', ...op, unit: 'percent' })}>
          <LimitChart label="Apple operating margin against a limit" periods={op.periods} series={op.series[0]!} unit="percent" initial={{ value: 28, holds: 'above', label: 'Your limit' }} min={20} max={36} height={300} />
        </ChartFrame>
        <ChartFrame title="What each year’s sales paid for" subtitle="Apple’s sales, split into costs and operating profit" source={sales.source} table={seriesTable({ caption: 'Apple costs and profit', periods: costPeriods, series: costSeries, unit: 'currency', currency: usd })}>
          <BarSeries label="Apple costs and operating profit" periods={costPeriods} series={costSeries} mode="stacked" unit="currency" currency={usd} height={300} />
        </ChartFrame>
        <ChartFrame title="JPMorgan’s revenue, and its return on shareholders’ money" subtitle="Two units, so two scales on two strips" source={bankSales.source} table={seriesTable({ caption: 'JPMorgan revenue and ROE', periods: bankSales.periods, series: [bankSales.series[0]!, { ...roe.series[0]!, unit: 'percent' }], unit: 'currency', currency: usd })}>
          <Combo label="JPMorgan revenue and return on equity" periods={bankSales.periods} bars={[bankSales.series[0]!]} line={{ ...roe.series[0]!, color: 2 }} lineUnit="percent" unit="currency" currency={usd} height={320} />
        </ChartFrame>
        <ChartFrame className={wide} title="Three accounting checks on Apple" subtitle="Each has its own published scale. A result is a reason to look closer, not a finding" source={sales.source}
          table={{ caption: 'Apple accounting checks', columns: ['Check', 'Result'], rows: ['beneish_m', 'altman_z', 'piotroski_f'].map((k) => ({ label: metric(apple, k).definition.label, cells: [{ text: String(value(k)?.value?.toFixed(2) ?? 'Not available'), raw: value(k)?.value, reason: value(k)?.reason }] })) }}>
          <div className="grid gap-8 sm:grid-cols-3">
            {([['beneish_m', 'beneish'], ['altman_z', 'altman'], ['piotroski_f', 'piotroski']] as const).map(([k, s]) => <Dial key={k} label={metric(apple, k).definition.label} value={value(k)?.value ?? null} reason={value(k)?.reason} scale={DIAL_SCALES[s]} plain={metric(apple, k).definition.plain} />)}
          </div>
        </ChartFrame>
        <ChartFrame className={wide} title="Apple sells most in the December quarter" subtitle="Revenue by quarter" source={quarters.source} table={seriesTable({ caption: 'Apple quarterly revenue', ...quarters, unit: 'currency', currency: usd })}>
          <LineArea label="Apple revenue by quarter" {...quarters} unit="currency" currency={usd} area height={240} />
        </ChartFrame>
        <ChartFrame className={wide} title="Growth, year by year" subtitle="Change on the year before" source={growth.source} table={gridTable('Apple growth', 'Measure', growth.periods.map((p) => p.short), heatRows, 'percent')}>
          <Heatmap caption="Apple growth by year" first="Measure" columns={growth.periods.map((p) => p.short)} rows={heatRows} unit="percent" low="Shrank" high="Grew" />
          <div className="mt-6"><Heatmap caption="JPMorgan growth by year" first="Measure" columns={bankGrowth.periods.map((p) => p.short)} rows={bankRows} unit="percent" low="Shrank" high="Grew" /></div>
        </ChartFrame>
        <ChartFrame title="What pays for Apple’s assets" subtitle="Balance sheet at the end of the year" source={sales.source} table={partsTable('Apple funding', funding, 'currency', usd)}>
          <SegmentBar label="How Apple is funded" segments={funding} unit="currency" currency={usd} />
        </ChartFrame>
        <ChartFrame title="Interest cover is missing for recent years" subtitle="Times that profit covers interest" source={cover.source} table={seriesTable({ caption: 'Apple interest cover', ...cover, unit: 'ratio' })}>
          <LineArea label="Apple interest cover" {...cover} unit="ratio" height={200} />
        </ChartFrame>
        <div className={wide}><Flow company={bank} lines={bankLines[0]} /></div>
        <ChartFrame className={wide} title="Apple’s recent filings" source={{ ...sales.source, asOf: filings[0]?.date }} table={eventsTable('Apple filings', filings)}><Timeline label="Apple filings" events={filings} /></ChartFrame>
        <ChartFrame className={wide} title="P/E needs a price, and we do not have one" source={sales.source} table={seriesTable({ caption: 'Apple P/E', ...pick(apple, ['pe']), unit: 'ratio' })}>{null}</ChartFrame>
        <div className={wide}><h3 className="mb-3 text-[1.375rem]">Apple, daily prices</h3><TradingViewChart exchange="NASDAQ" symbol="AAPL" name="Apple" /></div>
        <div><h3 className="mb-3 text-[1.375rem]">HDFC Bank, daily prices</h3><TradingViewChart exchange="NSE" symbol="HDFCBANK" name="HDFC Bank" /></div>
        <div><h3 className="mb-3 text-[1.375rem]">A listing we have not checked</h3><TradingViewChart exchange="NSE" symbol="20MICRONS" name="20 Microns" /></div>
        <div className={wide}>
          <h3 className="mb-3 text-[1.375rem]">In a table row</h3>
          <table className="w-full text-sm">
            <thead><tr className="border-b border-rule-strong text-left text-ink-soft"><th scope="col" className="py-2">Company</th><th scope="col" className="py-2">Net margin</th></tr></thead>
            <tbody>{[apple, bank].map((c) => <tr key={c.instrument.id} className="border-b border-rule"><th scope="row" className="py-2 pr-4 text-left font-normal">{c.instrument.name}</th><td className="w-3/5 py-2"><CompareBar value={metric(c, 'net_margin').latest?.value ?? null} all={[apple, bank].map((k) => metric(k, 'net_margin').latest?.value ?? null)} unit="percent" /></td></tr>)}</tbody>
          </table>
        </div>
        <ChartFrameSkeleton height={200} />
      </div>
      <EdgeCases />
    </main>
  );
}
