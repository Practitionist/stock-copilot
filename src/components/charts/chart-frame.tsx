import type { ReactNode } from 'react';
import { AsOf, AsOfEach } from '@/components/data/as-of';
import { NotAvailable } from '@/components/data/not-available';
import { NOT_AVAILABLE } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { ChartSource, ChartTable } from './types';
import { ViewSwitch } from './view-switch';

export interface ChartFrameProps {
  /** Say what the chart shows or asks: "Profit grew faster than sales". Must be true of the figures passed in. */
  title: ReactNode;
  /** What is measured and in what unit: "Apple, year to September, $ billion". */
  subtitle?: ReactNode;
  table: ChartTable;
  source: ChartSource;
  /** Marks made-up data. Required for anything that is not a company's real figures. */
  example?: boolean;
  /** One or two sentences under the chart: how to read it, or what to be careful about. */
  note?: ReactNode;
  /** Forces the empty state and says why. Without it, a table with no figures at all is treated as empty. */
  empty?: string | null;
  headingLevel?: 2 | 3 | 4;
  /** For a chart whose title and subtitle are already said in the words beside it. They are still read out. */
  hideTitle?: boolean;
  className?: string;
  children: ReactNode;
}

export function DataTable({ table }: { table: ChartTable }) {
  return (
    <div role="region" aria-label={table.caption} tabIndex={0} className="max-h-[26rem] max-w-full overflow-auto">
      <table className="w-full border-separate border-spacing-0 text-sm">
        <caption className="sr-only">{table.caption}</caption>
        <thead>
          <tr>{table.columns.map((c, i) => <th key={c} scope="col" className={cn('sticky top-0 border-b border-rule-strong bg-paper py-2 font-semibold text-ink-soft', i === 0 ? 'left-0 z-10 pr-3 text-left' : 'pl-3 text-right')}>{c}</th>)}</tr>
        </thead>
        <tbody>
          {table.rows.map((r, k) => (
            <tr key={`${r.label}-${k}`}>
              <th scope="row" className="sticky-col sticky left-0 border-b border-rule bg-paper py-2 pr-3 text-left font-normal">{r.label}</th>
              {r.cells.map((c, i) => (
                <td key={i} data-raw={c.raw ?? undefined} className="tabular border-b border-rule py-2 pl-3 text-right">
                  {c.text === NOT_AVAILABLE ? <NotAvailable reason={c.reason} /> : c.text}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Every chart sits in one of these: a finding, the picture, where it came from, and the same figures as a table. */
export function ChartFrame({ title, subtitle, table, source, example, note, empty, headingLevel = 3, hideTitle, className, children }: ChartFrameProps) {
  const Heading = `h${headingLevel}` as const;
  const cells = table.rows.flatMap((r) => r.cells);
  const gaps = cells.filter((c) => c.text === NOT_AVAILABLE);
  const timed = table.columns[0] === 'Period';
  const reason = empty ?? (cells.length === 0 || gaps.length === cells.length ? gaps.find((c) => c.reason)?.reason ?? 'No source we can use reports these figures yet.' : null);
  const sourceLine = source.name == null && source.asOf == null ? null : source.each ? <AsOfEach items={source.each} /> : <AsOf date={source.asOf} label="Figures to" source={source.name} sourceUrl={source.url} />;
  return (
    <figure className={cn('panel min-w-0 p-4 sm:p-5', className)}>
      <figcaption className={hideTitle ? 'sr-only' : 'mb-4'}>
        {example ? <p className="mb-1 text-[13px] font-semibold text-pen">Example with made-up figures</p> : null}
        <Heading className="text-lg leading-snug">{title}</Heading>
        {subtitle ? <p className="mt-1 text-sm text-ink-soft">{subtitle}</p> : null}
      </figcaption>
      {reason ? (
        <div className="border-y border-dashed border-rule-strong py-8 text-ink-soft">
          <p className="font-semibold text-ink">{NOT_AVAILABLE}</p>
          <p className="mt-1 max-w-prose text-sm">{reason}</p>
        </div>
      ) : (
        <ViewSwitch
          fileName={table.caption.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}
          chart={<>{children}{note || (timed && gaps.length) ? <div className="mt-3 max-w-prose space-y-1 text-sm text-ink-soft">{note ? <p>{note}</p> : null}{timed && gaps.length ? <p>Gaps are periods with no figure we can use. The table says why.</p> : null}</div> : null}</>}
          table={<DataTable table={table} />}
          source={example ? 'Made-up figures, to show how this looks' : sourceLine}
        />
      )}
    </figure>
  );
}

/** Same height as the chart it stands in for, so nothing jumps when the figures arrive. */
export function ChartFrameSkeleton({ height = 260, label = 'Loading chart' }: { height?: number; label?: string }) {
  return (
    <div role="status" className="panel p-4 sm:p-5">
      <span className="sr-only">{label}</span>
      <div aria-hidden className="animate-pulse motion-reduce:animate-none">
        <div className="h-6 w-2/3 rounded-sm bg-sunken" /><div className="mt-2 h-4 w-1/3 rounded-sm bg-sunken" />
        <div className="mt-5 h-11 w-1/2 rounded-sm bg-sunken" />
        <div className="mt-4 flex items-end gap-[6%] border-b border-rule" style={{ height }}>{[46, 62, 58, 71, 84, 93].map((h) => <div key={h} className="grow bg-sunken" style={{ height: `${h}%` }} />)}</div>
        <div className="h-[4.5rem]" />
      </div>
    </div>
  );
}
