'use client';
import dynamic from 'next/dynamic';
import type { ReactNode } from 'react';
import { BarSeries } from '@/components/charts/bar-series';
import { DataTable } from '@/components/charts/chart-frame';
import { Combo } from '@/components/charts/combo';
import { FocusLines } from '@/components/charts/focus-lines';
import { LineArea } from '@/components/charts/line-area';
import { RankBars } from '@/components/charts/rank-bars';
import { cell, flowTable, seriesTable } from '@/components/charts/tables';
import type { ChartTable } from '@/components/charts/types';
import { ViewSwitch } from '@/components/charts/view-switch';
import { RedFlagList } from '@/components/data/red-flag-list';
import { Skeleton } from '@/components/ui/skeleton';
import type { ChartData, Provenance, ResolvedBlock, ResolvedBoard } from '@/contracts';
import { StatementTable } from '@/features/company/statements';
import { labelOf } from '@/lib/board/rules';
import { formatNumber, NOT_AVAILABLE, shownUnit } from '@/lib/format';
import { endsInWords, reportsOf } from '@/lib/ends';
import { externalUrl } from '@/components/data/safe-url';
import { RequestError } from '@/features/copilot/http';
import type { ScenarioRequest } from './scenario/scenario-block';
import { NoteBody, QuotesBody } from './words';
import { MOST_LINES, panels, reach } from './layout';
import { LatestTable } from './latest-table';
import { Tiles } from './tiles';

const waiting = (height: string) => function Waiting() { return <Skeleton className={height} />; };
// Drawn on few boards, so their code comes only when one of them is there.
const Price = dynamic(() => import('@/components/charts/trading-view-chart').then((m) => m.TradingViewChart), { loading: waiting('h-80') });
const Flow = dynamic(() => import('./flow-body').then((m) => m.FlowBody), { loading: waiting('h-90') });
const Scenario = dynamic(() => import('./scenario/scenario-block').then((m) => m.ScenarioBlock), { loading: waiting('h-90') });
const Screen = dynamic(() => import('./screen-body').then((m) => m.ScreenBody), { loading: waiting('h-60') });

type Of<T extends ResolvedBlock['type']> = Extract<ResolvedBlock, { type: T }>;
export type Names = { company: (id: string) => string; measure: (key: string) => string };
/** A shared board has no version and no history, and is drawn the same. */
export type DrawnBoard = Pick<ResolvedBoard, 'companies' | 'board'>;
export const namesOn = (board: Pick<ResolvedBoard, 'companies'>): Names => ({ company: (id) => board.companies.find((c) => c.id === id)?.short ?? id, measure: labelOf });

/** One figure or line of a block: what it is called there, whose it is, when it ends and where it came from. */
export interface From { name: string; company: string; end: string | null; provenance: Provenance | null }
/** When the figures end and where they came from, true for each of them. A company with one report behind it is a link by its name; with several, each report is named. */
export function Sources({ from, marked }: { from: readonly From[]; /** Older figures carry their date where they stand. */ marked?: boolean }) {
  const known = from.filter((f) => f.provenance);
  if (!known.length) return null;
  const links = [...Map.groupBy(known, (f) => f.company)].flatMap(([company, mine]) => { const reports = reportsOf(mine.map((f) => ({ source: f.provenance!.source, url: f.provenance!.sourceUrl }))); return reports.map((r) => ({ key: `${company} ${r.label}`, text: reports.length > 1 ? r.label.includes(company) ? r.label : `${company}, ${r.label.charAt(0).toLowerCase()}${r.label.slice(1)}` : company, what: r.label, url: externalUrl(r.url) })); });
  return (
    <span className="text-[13px] text-ink-faint">
      {endsInWords(from.flatMap((f) => (f.end ? [{ name: f.name, end: f.end }] : [])), { marked }) ?? 'Date not available'}. {links.length > 1 ? 'Sources' : 'Source'}: {links.map(({ key, text, what, url }, i) => (
        <span key={key}>{i ? '; ' : ''}{url ? <a href={url} target="_blank" rel="noreferrer" title={what} className="underline underline-offset-4">{text}<span className="sr-only">, {text === what ? '' : `${what}, `}opens in a new tab</span></a> : <span title={what}>{text}</span>}</span>
      ))}
    </span>
  );
}
const fromSeries = (d: Pick<ChartData, 'series'>, names: Names): From[] => d.series.flatMap((s) => {
  const one = { name: s.name, company: names.company(s.companyId), end: s.ends.findLast((e, i) => e && s.values[i] !== null) ?? null, provenance: s.source };
  // The first year of a change may stand in another report. It dates nothing.
  return s.earlier ? [one, { ...one, end: null, provenance: s.earlier }] : [one];
});
const fileName = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** A picture, the same figures as a table, and the source, with a switch between the two. */
export function Switchable({ name, table, source, children }: { name: string; table: ChartTable; source: ReactNode; children: ReactNode }) {
  return <ViewSwitch fileName={fileName(name)} chart={children} table={<DataTable table={table} />} source={source} />;
}

function ChartBody({ block, names }: { block: Of<'chart'>; names: Names }) {
  const d = block.data!;
  const currency = d.currency ?? undefined, unit = d.series.every((s) => shownUnit(s.metricKey, d.unit) !== d.unit) ? shownUnit(d.series[0].metricKey, d.unit) : d.unit;
  const source = <Sources from={fromSeries(d, names)} />;
  const table = seriesTable({ caption: block.heading, periods: d.periods, series: d.series.map((s) => ({ ...s, unit: shownUnit(s.metricKey, s.unit) })), unit, currency });
  if (d.kind === 'combo' && d.series.length === 2) {
    return <Switchable name={block.heading} source={source} table={table}><Combo label={block.heading} periods={d.periods} bars={[d.series[0]]} line={d.series[1]} unit={unit} lineUnit={d.lineUnit ?? undefined} currency={currency} height={250} /></Switchable>;
  }
  const asked = d.series.find((s) => s.companyId === d.focus)?.id ?? null;
  if (d.kind === 'rank') {
    const [period, end] = d.periods;
    if (end) {
      const moved = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${formatNumber(Math.abs(v))} points`;
      const rows: ChartTable = { caption: block.heading, columns: ['Company', period.short, end.short, 'Change'], rows: d.series.map((s) => ({ label: s.name, cells: [cell(s.values[0], 'finePercent', currency), cell(s.values[1], 'finePercent', currency), { text: moved(s.change ?? 0), raw: s.change ?? null }] })) };
      const good = d.higherIsBetter === null ? '' : `${d.higherIsBetter ? 'A rise' : 'A fall'} is an improvement for this measure. Most improved first.`;
      return <Switchable name={block.heading} source={source} table={rows}><p className="mb-3 text-[13px] text-ink-soft">From {period.short} to {end.short}, in percentage points. {good}</p><RankBars label={`${block.heading}, from ${period.short} to ${end.short}`} series={d.series.map((s) => ({ ...s, values: [s.change ?? null] }))} focusId={asked} unit={unit} say={moved} /></Switchable>;
    }
    const word = d.higherIsBetter === null ? 'Highest first.' : d.higherIsBetter ? 'Higher is better for this measure. Highest first.' : 'Lower is better for this measure. Lowest first.';
    // One row for each company here, because there is only one period.
    const inOrder = d.series.filter((s) => !s.apart), beside = d.series.filter((s) => s.apart);
    const rows: ChartTable = { caption: block.heading, columns: ['Company', period.short], rows: d.series.map((s) => ({ label: s.apart ? `${s.name} (not in the order)` : s.name, cells: [cell(s.values[0], unit, currency)] })) };
    return <Switchable name={block.heading} source={source} table={rows}><p className="mb-3 text-[13px] text-ink-soft">{period.label}. {word}</p><RankBars label={`${block.heading}, ${period.label}`} series={inOrder} focusId={asked} unit={unit} currency={currency} />{beside.length ? <div className="mt-4 border-t border-rule pt-3"><p className="mb-3 text-[13px] text-ink-soft">Not in the order: {beside.map((s) => `${s.name}, because ${s.apart}`).join('. ')}.</p><RankBars label={`${block.heading}, not in the order`} series={beside} focusId={asked} unit={unit} currency={currency} most={Math.max(...d.series.map((s) => s.values[0] ?? 0))} /></div> : null}</Switchable>;
  }
  if (d.kind === 'line' && asked && d.series.length > MOST_LINES && new Set(d.series.map((s) => s.metricKey)).size === 1) {
    return <Switchable name={block.heading} source={source} table={table}><FocusLines label={block.heading} periods={d.periods} series={d.series} focusId={asked} unit={unit} currency={currency} /></Switchable>;
  }
  const parts = panels(d.series, names);
  const include = parts.length > 1 ? reach(d.series) : undefined;
  const gaps = d.series.some((s) => s.values.some((v) => v === null));
  return (
    <Switchable name={block.heading} source={source} table={table}>
      <div className={parts.length > 1 ? 'small-charts grid grid-cols-[repeat(auto-fit,minmax(min(100%,16rem),1fr))] gap-x-6 gap-y-6' : undefined}>
        {parts.map((p) => {
          const label = p.title ? `${block.heading}, ${p.title}` : block.heading;
          const height = parts.length > 1 ? 130 : 210;
          const props = { label, periods: d.periods, series: p.series, unit, currency, height, include };
          return (
            <div key={p.title ?? 'all'} className="min-w-0 break-inside-avoid">
              {p.title ? <h4 className="mb-1 text-sm">{p.title}</h4> : null}
              {d.kind === 'bars' ? <BarSeries {...props} /> : <LineArea {...props} among={d.series} />}
            </div>
          );
        })}
      </div>
      {parts.length > 1 ? <p className="mt-3 text-[13px] text-ink-soft">{parts.length} small charts on one scale, because {d.series.length} {d.kind === 'bars' ? 'sets of bars' : 'lines'} together could not be told apart.</p> : null}
      {gaps ? <p className="mt-2 text-[13px] text-ink-soft">Gaps are periods with no figure we can use. The table says why.</p> : null}
    </Switchable>
  );
}

/** Every period of the board, newest first so that a phone shows the latest without scrolling. */
function SpanTable({ block, names }: { block: Of<'compare'>; names: Names }) {
  const d = block.data!;
  if (d.over !== 'span') return null;
  const order = d.periods.map((_, i) => i).reverse();
  const table: ChartTable = {
    caption: block.heading, columns: ['Measure', ...order.map((i) => d.periods[i].short)],
    rows: d.series.map((s) => ({ label: s.name, cells: order.map((i) => cell(s.values[i], shownUnit(s.metricKey, s.unit), s.currency ?? undefined, s.reasons[i])) })),
  };
  return <><DataTable table={table} /><p className="mt-3"><Sources from={fromSeries(d, names)} /></p></>;
}

function body(block: Exclude<ResolvedBlock, { type: 'scenario' }>, board: DrawnBoard, names: Names): ReactNode {
  switch (block.type) {
    case 'tiles': return <Tiles block={block} names={names} />;
    case 'chart': return <ChartBody block={block} names={names} />;
    case 'compare': return block.data!.over === 'latest' ? <LatestTable block={block} board={board} names={names} /> : <SpanTable block={block} names={names} />;
    case 'statements': { const { statement: id, title, rows, lines } = block.data!; return <StatementTable s={{ id, title, rows }} lines={lines} name={names.company(block.companyIds[0])} />; }
    case 'moneyFlow': return <Flow block={block} table={flowTable} />;
    case 'redFlags': return (
      <div className="space-y-5">
        {block.data!.companies.map((c) => <div key={c.companyId}>{block.data!.companies.length > 1 ? <h4 className="mb-1 text-sm">{names.company(c.companyId)}</h4> : null}<RedFlagList flags={c.flags} /></div>)}
      </div>
    );
    case 'screen': return <Screen block={block} />;
    case 'quotes': return <QuotesBody quotes={block.data!.quotes} />;
    case 'note': return <NoteBody note={block.data!} />;
    case 'price': return <Price exchange={block.data!.instrument.exchange} symbol={block.data!.instrument.symbol} name={names.company(block.data!.instrument.id)} />;
  }
}

export interface BlockBodyProps {
  block: ResolvedBlock; board: DrawnBoard;
  /** Notes said elsewhere: once for the board, or by the page around it. */
  without?: readonly string[] | 'all';
  /** Saves changed assumptions of a what-if. Without it they can only be read. */
  onScenario?: (request: ScenarioRequest) => Promise<boolean>;
  /** Someone else's board. */
  shared?: boolean;
  /** Of the block's own heading, written by the frame around this. */
  headingLevel?: 2 | 3;
}
/** Said in the block itself, however many blocks say it: a figure that misleads is read where it stands. */
function Cautions({ texts }: { texts: readonly string[] | undefined }) {
  if (!texts?.length) return null;
  return <ul className="mt-3 max-w-prose space-y-1 border-l-4 border-warn pl-3 text-sm">{texts.map((t) => { const at = t.indexOf(': ') + 1; return <li key={t}><strong>{t.slice(0, at)}</strong>{t.slice(at)}</li>; })}</ul>;
}
/** What is inside a block, or the reason there is nothing. */
export function BlockBody({ block, board, without = [], onScenario, shared, headingLevel = 3 }: BlockBodyProps) {
  const notes = without === 'all' ? [] : block.notes.filter((n) => !without.includes(n));
  // A what-if says its own notes, next to its assumptions.
  if (block.type === 'scenario') {
    const save = onScenario && (async (request: ScenarioRequest) => { if (!(await onScenario(request))) throw new RequestError('NOT_SAVED', 'This was not saved. The line at the top of the board says why.', 0); });
    return <><Scenario block={block} onChange={save} hideHeading headingLevel={headingLevel} shared={shared} /><Cautions texts={block.cautions} /></>;
  }
  return (
    <>
      {block.data === null ? (
        <div className="rounded-md bg-sunken px-4 py-5">
          <p className="font-semibold">{NOT_AVAILABLE}</p>
          <p className="mt-1 max-w-prose text-sm text-ink-soft">{block.reason ?? 'There is nothing to show here.'}</p>
        </div>
      ) : body(block, board, namesOn(board))}
      <Cautions texts={block.data === null ? undefined : block.cautions} />
      {notes.length ? <ul className="mt-3 max-w-prose space-y-1 text-[13px] text-ink-soft">{notes.map((n) => <li key={n}>{n}</li>)}</ul> : null}
    </>
  );
}
