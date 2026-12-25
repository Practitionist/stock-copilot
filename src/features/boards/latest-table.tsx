import { CompareBar } from '@/components/charts/compare-bar';
import type { ChartColor } from '@/components/charts/types';
import { NotAvailable } from '@/components/data/not-available';
import type { ResolvedBlock } from '@/contracts';
import { formatMetric } from '@/lib/format';
import { Sources, type DrawnBoard, type Names } from './block-body';
import { leadOf } from './tiles';

type CompareBlock = Extract<ResolvedBlock, { type: 'compare' }>;

/** Companies side by side, one row for each measure, with bars where the row has one scale. */
export function LatestTable({ block, board, names }: { block: CompareBlock; board: DrawnBoard; names: Names }) {
  const d = block.data!;
  if (d.over !== 'latest') return null;
  const points = d.rows.flatMap((r) => r.cells.flatMap((c) => (c.point ? [{ companyId: c.companyId, point: c.point }] : [])));
  const newest = points.map((p) => p.point.periodEnd).sort().at(-1) ?? null;
  const color = (id: string) => ((board.board.companyIds.indexOf(id) % 7) + 1) as ChartColor;
  return (
    <>
      <div role="region" aria-label={block.heading} tabIndex={0} className="max-w-full overflow-x-auto">
        <table className="w-full border-separate border-spacing-0 text-sm">
          <caption className="sr-only">{block.heading}</caption>
          <thead><tr>
            <th scope="col" className="sticky left-0 z-10 border-b border-rule-strong bg-paper py-2 pr-4 text-left font-semibold text-ink-soft">Measure</th>
            {block.companyIds.map((id) => <th key={id} scope="col" className="border-b border-rule-strong py-2 pl-5 text-right font-semibold">{names.company(id)}</th>)}
          </tr></thead>
          <tbody>
            {d.rows.map((r) => {
              const all = r.cells.map((c) => c.point?.value ?? null);
              return (
                <tr key={r.metricKey}>
                  <th scope="row" className="sticky left-0 z-10 w-44 min-w-32 border-b border-rule bg-paper py-2.5 pr-4 text-left leading-tight font-normal">{r.label}</th>
                  {r.cells.map((c) => (
                    <td key={c.companyId} className="tabular border-b border-rule py-2.5 pl-5 text-right whitespace-nowrap">
                      {c.point?.value == null ? <NotAvailable reason={c.reason} />
                        : c.share === null ? formatMetric(c.point, r.unit)
                        : <CompareBar value={c.point.value} all={all} unit={r.unit} currency={c.point.currency === 'USD' ? 'USD' : 'INR'} color={color(c.companyId)} />}
                      {c.point?.caution && /growth|cagr/.test(r.metricKey) ? <span className="block text-[13px] font-semibold whitespace-normal text-warn">{leadOf(c.point.caution)}</span> : null}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-3"><Sources date={newest} from={points.map((p) => ({ name: names.company(p.companyId), provenance: p.point.provenance }))} /></p>
    </>
  );
}
