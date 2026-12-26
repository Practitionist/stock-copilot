import { CompareBar } from '@/components/charts/compare-bar';
import type { ChartColor } from '@/components/charts/types';
import { NotAvailable } from '@/components/data/not-available';
import type { MetricPoint, ResolvedBlock } from '@/contracts';
import { olderEnd } from '@/lib/ends';
import { formatMetric, shownUnit } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Sources, type DrawnBoard, type Names } from './block-body';
import { leadOf } from './tiles';
import { wideLabel } from '@/lib/board/rules';

type CompareBlock = Extract<ResolvedBlock, { type: 'compare' }>;

/** With more companies than this each gets a row and each measure a column, so the table still fits. */
const MOST_COLUMNS = 5;
function ByCompany({ block, names, points }: { block: CompareBlock; names: Names; points: { companyId: string; point: MetricPoint }[] }) {
  const d = block.data!;
  if (d.over !== 'latest') return null;
  // The company a question is about comes first on its board.
  const [focus] = block.companyIds, ends = points.map((p) => p.point.periodEnd);
  return (
    <>
      <div role="region" aria-label={block.heading} tabIndex={0} className="max-w-full overflow-x-auto">
        <table className="w-full border-separate border-spacing-0 text-sm">
          <caption className="sr-only">{block.heading}</caption>
          <thead><tr>
            <th scope="col" className="sticky-col sticky left-0 z-10 border-b border-rule-strong bg-paper py-2 pr-4 text-left align-bottom font-semibold text-ink-soft">Company</th>
            {d.rows.map((r) => <th key={r.metricKey} scope="col" className="min-w-20 border-b border-rule-strong py-2 pl-4 text-right align-bottom leading-tight font-semibold">{wideLabel(r.metricKey)}{r.higherIsBetter === null ? null : <span className="mt-0.5 block text-[13px] font-normal text-ink-faint">{r.higherIsBetter ? 'higher is better' : 'lower is better'}</span>}</th>)}
          </tr></thead>
          <tbody>
            {block.companyIds.map((id) => (
              <tr key={id}>
                <th scope="row" className={cn('sticky-col sticky left-0 z-10 border-b border-rule bg-paper py-2.5 pr-4 text-left leading-tight', id === focus ? 'font-semibold' : 'font-normal')}>{names.company(id)}</th>
                {d.rows.map((r) => {
                  const c = r.cells.find((x) => x.companyId === id), older = olderEnd(c?.point?.periodEnd, ends);
                  return <td key={r.metricKey} className={cn('tabular border-b border-rule py-2.5 pl-4 text-right whitespace-nowrap', id === focus && 'font-semibold')}>{c?.point?.value == null ? <NotAvailable reason={c?.reason} /> : formatMetric(c.point, shownUnit(r.metricKey, r.unit))}{older ? <span className="block text-[13px] font-normal text-ink-faint">{older}</span> : null}{c?.note ? <span className="block max-w-40 text-[13px] font-normal whitespace-normal text-ink-faint">{c.note}</span> : null}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3"><Sources marked from={points.map((p) => ({ name: names.company(p.companyId), company: names.company(p.companyId), end: p.point.periodEnd, provenance: p.point.provenance }))} /></p>
    </>
  );
}

/** Companies side by side, one row for each measure, with bars where the row has one scale. */
export function LatestTable({ block, board, names }: { block: CompareBlock; board: DrawnBoard; names: Names }) {
  const d = block.data!;
  if (d.over !== 'latest') return null;
  const points = d.rows.flatMap((r) => r.cells.flatMap((c) => (c.point ? [{ companyId: c.companyId, point: c.point }] : [])));
  const ends = points.map((p) => p.point.periodEnd);
  if (block.companyIds.length > MOST_COLUMNS) return <ByCompany block={block} names={names} points={points} />;
  const color = (id: string) => ((board.board.companyIds.indexOf(id) % 7) + 1) as ChartColor;
  return (
    <>
      <div role="region" aria-label={block.heading} tabIndex={0} className="max-w-full overflow-x-auto">
        <table className="w-full border-separate border-spacing-0 text-sm">
          <caption className="sr-only">{block.heading}</caption>
          <thead><tr>
            <th scope="col" className="sticky-col sticky left-0 z-10 border-b border-rule-strong bg-paper py-2 pr-4 text-left font-semibold text-ink-soft">Measure</th>
            {block.companyIds.map((id) => <th key={id} scope="col" className="border-b border-rule-strong py-2 pl-5 text-right font-semibold">{names.company(id)}</th>)}
          </tr></thead>
          <tbody>
            {d.rows.map((r) => {
              const all = r.cells.map((c) => c.point?.value ?? null);
              return (
                <tr key={r.metricKey}>
                  <th scope="row" className="sticky-col sticky left-0 z-10 w-44 min-w-32 border-b border-rule bg-paper py-2.5 pr-4 text-left leading-tight font-normal">{r.label}</th>
                  {r.cells.map((c) => (
                    <td key={c.companyId} className="tabular border-b border-rule py-2.5 pl-5 text-right whitespace-nowrap">
                      {c.point?.value == null ? <NotAvailable reason={c.reason} />
                        : c.share === null ? formatMetric(c.point, shownUnit(r.metricKey, r.unit))
                        : <CompareBar value={c.point.value} all={all} unit={shownUnit(r.metricKey, r.unit)} currency={c.point.currency === 'USD' ? 'USD' : 'INR'} color={color(c.companyId)} />}
                      {olderEnd(c.point?.periodEnd, ends) ? <span className="block text-[13px] text-ink-faint">{olderEnd(c.point?.periodEnd, ends)}</span> : null}
                      {c.note ? <span className="ml-auto block max-w-40 text-[13px] whitespace-normal text-ink-faint">{c.note}</span> : null}
                      {c.point?.caution && /growth|cagr/.test(r.metricKey) ? <span className="block text-[13px] font-semibold whitespace-normal text-warn">{leadOf(c.point.caution)}</span> : null}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-3"><Sources marked from={points.map((p) => ({ name: names.company(p.companyId), company: names.company(p.companyId), end: p.point.periodEnd, provenance: p.point.provenance }))} /></p>
    </>
  );
}
