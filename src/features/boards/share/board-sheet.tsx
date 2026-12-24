import type { ReactNode } from 'react';
import { BarSeries } from '@/components/charts/bar-series';
import { ChartFrame, DataTable } from '@/components/charts/chart-frame';
import { Combo } from '@/components/charts/combo';
import { buildFlow, flowInput } from '@/components/charts/geometry/flow';
import { LineArea } from '@/components/charts/line-area';
import { metricTile, MetricTile } from '@/components/charts/metric-tile';
import { MoneyFlow } from '@/components/charts/money-flow';
import { cell, flowTable, seriesTable } from '@/components/charts/tables';
import { TradingViewChart } from '@/components/charts/trading-view-chart';
import { QuoteText } from '@/components/data/quote-text';
import { RedFlagList } from '@/components/data/red-flag-list';
import { externalUrl } from '@/components/data/safe-url';
import { METRIC_BY_KEY, type BoardSeries, type ResolvedBlock, type SharedBoard } from '@/contracts';
import { StatementTable } from '@/features/company/statements';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import { ScenarioBlock } from '../scenario/scenario-block';
import { collectSources } from './sources';
import './print.css';

/** What a printed or shared board needs. A ResolvedBoard fits too. */
export type SheetBoard = Pick<SharedBoard, 'title' | 'companies' | 'blocks'>;
export interface BoardSheetProps {
  board: SheetBoard;
  /** Said under the title, for example the date. */
  subtitle: ReactNode;
  /** Someone else's board: their assumptions, not the reader's. */
  shared?: boolean;
  /** Buttons beside the title. Not printed. */
  actions?: ReactNode;
  /** Draws a block another way. Null uses the plain version here. */
  renderBlock?: (block: ResolvedBlock) => ReactNode | null;
}
export const NOT_ADVICE = 'For research and education only. This is not investment advice or a recommendation to buy, sell or hold.';

const nameOf = (board: SheetBoard, id: string) => board.companies.find((c) => c.id === id)?.short ?? id;
const inr = (c: string | null | undefined) => (c === 'USD' ? 'USD' as const : 'INR' as const);
const seriesSource = (series: readonly BoardSeries[]) => { const s = series.find((x) => x.source); return { name: s?.source?.source ?? null, url: s?.source?.sourceUrl, asOf: s?.ends.findLast((e) => e !== null) ?? null }; };

function Chart({ block }: { block: Extract<ResolvedBlock, { type: 'chart' }> }) {
  const d = block.data!, currency = d.currency ?? 'INR';
  const [first, second] = d.series;
  const table = seriesTable({ caption: block.heading, periods: d.periods, series: d.series, unit: d.unit, currency });
  const shared = { label: block.heading, periods: d.periods, unit: d.unit, currency };
  // The heading is already above the block.
  return (
    <ChartFrame title={block.heading} hideTitle table={table} source={seriesSource(d.series)} className="border-t-0 pt-0">
      {d.kind === 'combo' && second ? <Combo {...shared} bars={[first]} line={second} lineUnit={d.lineUnit ?? undefined} /> : d.kind === 'line' && d.series.length <= 4 ? <LineArea {...shared} series={d.series} /> : <BarSeries {...shared} series={d.series} />}
    </ChartFrame>
  );
}

function Compare({ block, board }: { block: Extract<ResolvedBlock, { type: 'compare' }>; board: SheetBoard }) {
  const d = block.data!;
  if (d.over === 'span') return <DataTable table={{ caption: block.heading, columns: ['Period', ...d.series.map((s) => s.name)], rows: d.periods.map((p, i) => ({ label: p.label, cells: d.series.map((s) => cell(s.values[i], s.unit, inr(s.currency), s.reasons[i])) })).reverse() }} />;
  const ids = d.rows[0]?.cells.map((c) => c.companyId) ?? [];
  return <DataTable table={{ caption: block.heading, columns: ['Measure', ...ids.map((id) => nameOf(board, id))], rows: d.rows.map((r) => ({ label: r.label, cells: r.cells.map((c) => cell(c.point?.value, r.unit, inr(c.point?.currency), c.reason)) })) }} />;
}

function Body({ block, board, shared }: { block: ResolvedBlock; board: SheetBoard; shared?: boolean }): ReactNode {
  if (block.type === 'scenario') return <ScenarioBlock block={block} shared={shared} hideHeading />;
  if (block.data === null) return <p className="border-y border-dashed border-rule-strong py-4 text-ink-soft">{block.reason}</p>;
  switch (block.type) {
    case 'tiles': return (
      <div className="grid gap-x-8 gap-y-6 sm:grid-cols-2 md:grid-cols-3">
        {block.data.tiles.map((t) => <MetricTile key={`${t.companyId}|${t.series.definition.key}`} {...metricTile(t.series)} label={board.companies.length > 1 ? `${nameOf(board, t.companyId)}: ${t.series.definition.label}` : t.series.definition.label} reason={t.reason} />)}
      </div>
    );
    case 'chart': return <Chart block={block} />;
    case 'compare': return <Compare block={block} board={board} />;
    case 'statements': return <StatementTable s={{ id: block.data.statement, title: block.data.title, rows: block.data.rows }} lines={block.data.lines} name={nameOf(board, block.companyIds[0])} />;
    case 'moneyFlow': {
      const { line } = block.data, built = buildFlow(flowInput(line.values)), currency = inr(line.currency);
      if ('reason' in built) return <p>{built.reason}</p>;
      return <ChartFrame title={block.heading} hideTitle className="border-t-0 pt-0" table={flowTable(block.heading, built.flow, currency)} source={{ name: line.provenance.source, url: line.provenance.sourceUrl, asOf: line.periodEnd }}><MoneyFlow label={block.heading} flow={built.flow} currency={currency} /></ChartFrame>;
    }
    case 'redFlags': return <div className="space-y-5">{block.data.companies.map((c) => <div key={c.companyId}>{block.data!.companies.length > 1 ? <h3 className="mb-2 text-lg">{nameOf(board, c.companyId)}</h3> : null}<RedFlagList flags={c.flags} /></div>)}</div>;
    case 'screen': {
      const { rows, columns, total } = block.data;
      return <><DataTable table={{ caption: block.heading, columns: ['Company', ...columns.map((k) => METRIC_BY_KEY.get(k)?.label ?? k)], rows: rows.map((r) => ({ label: r.instrument.name, cells: columns.map((k) => cell(r.values[k], METRIC_BY_KEY.get(k)?.unit ?? 'count', inr(r.instrument.currency), r.reasons?.[k])) })) }} />{total > rows.length ? <p className="mt-2 text-sm text-ink-soft">The first {rows.length} of {total}.</p> : null}</>;
    }
    case 'quotes': return <div className="space-y-5">{block.data.quotes.map((q) => <figure key={`${q.filingId}|${q.id}`}><blockquote className="border-l-2 border-rule-strong pl-3 break-words"><QuoteText quote={q.quote} /></blockquote><figcaption className="mt-1 text-[13px] text-ink-faint">{q.filingTitle}{q.page === null ? '' : `, page ${q.page}`}</figcaption></figure>)}</div>;
    case 'note': return <div className="max-w-prose space-y-1"><p className="whitespace-pre-wrap">{block.data.text}</p>{block.data.by === 'COPILOT' ? <p className="text-[13px] text-ink-faint">Written by AI{block.data.at ? ` on ${formatDate(block.data.at)}` : ''}. Its numbers were checked against the sources by code.</p> : null}</div>;
    case 'price': return <><div className="sheet-screen"><TradingViewChart exchange={block.data.instrument.exchange} symbol={block.data.instrument.symbol} name={nameOf(board, block.data.instrument.id)} /></div><p className="hidden text-ink-soft print:block">The price chart comes from TradingView and is only shown on screen.</p></>;
  }
}

/** Tables that can be longer than a page. Everything else is kept whole. */
const isLong = (b: ResolvedBlock) => b.type === 'screen' || b.type === 'quotes' || b.type === 'redFlags' || b.type === 'tiles' || (b.type === 'compare' && b.data?.over === 'span');

/** A board to read and not to change: for a shared link, and for paper. Sources are numbered and listed at the end. */
export function BoardSheet({ board, subtitle, shared, actions, renderBlock }: BoardSheetProps) {
  const sources = collectSources(board.blocks, new Map(board.companies.map((c) => [c.id, c.short])));
  return (
    <article className="board-sheet" data-wide>
      <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-ink pb-4">
        <div className="min-w-0"><h1 className="text-3xl break-words">{board.title}</h1><p className="mt-1 text-ink-soft">{subtitle}</p></div>
        {actions ? <div className="sheet-screen flex flex-wrap gap-2">{actions}</div> : null}
      </div>
      <p className="mt-3 text-sm text-ink-soft">{NOT_ADVICE}</p>
      {board.blocks.map((b) => {
        const numbers = sources.of.get(b.id) ?? [];
        return (
          <section key={b.id} aria-label={b.heading} className={cn('sheet-block border-t border-rule py-6 first-of-type:border-t-0', isLong(b) && 'sheet-long')}>
            <h2 className="mb-4 text-2xl">{b.heading}</h2>
            {renderBlock?.(b) ?? <Body block={b} board={board} shared={shared} />}
            {/* A scenario says its own notes, next to its assumptions. */}
            {b.notes.length && b.type !== 'scenario' ? <ul className="mt-3 max-w-prose space-y-1 text-sm text-ink-soft">{b.notes.map((n) => <li key={n}>{n}</li>)}</ul> : null}
            {numbers.length ? <p className="mt-3 text-[13px] text-ink-faint">{numbers.length === 1 ? 'Source' : 'Sources'}: {numbers.join(', ')}</p> : null}
          </section>
        );
      })}
      {sources.list.length ? (
        <section aria-label="Sources" className="sheet-sources border-t-2 border-ink pt-4">
          <h2 className="mb-3 text-2xl">Sources</h2>
          <ol className="space-y-1 text-sm">
            {sources.list.map((s) => { const url = externalUrl(s.url); return <li key={s.n} className="flex gap-2"><span className="tabular w-6 shrink-0 text-right text-ink-faint">{s.n}.</span><span className="min-w-0 break-words">{url ? <a href={url} target="_blank" rel="noreferrer" className="text-pen underline underline-offset-4">{s.title}</a> : s.title}{s.detail ? <span className="text-ink-soft">, {s.detail}</span> : null}</span></li>; })}
          </ol>
        </section>
      ) : null}
    </article>
  );
}
