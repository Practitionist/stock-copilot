'use client';
import Link from 'next/link';
import type { CSSProperties } from 'react';
import { CompareBar } from '@/components/charts/compare-bar';
import { FILL, ink } from '@/components/charts/heatmap';
import { heatLimit, heatStep } from '@/components/charts/geometry/marks';
import { Scatter } from '@/components/charts/scatter';
import { pointsTable } from '@/components/charts/tables';
import { NotAvailable } from '@/components/data/not-available';
import { companyHref } from '@/components/shell/company-search';
import { textLink } from '@/components/ui/styles';
import { METRIC_BY_KEY, type ResolvedBlock, type ScreenRow } from '@/contracts';
import { inWords } from '@/features/screener/in-words';
import { shortName } from '@/features/company/name';
import { formatByUnit } from '@/lib/format';
import { plural } from '@/lib/plural';
import { Switchable } from './block-body';

type ScreenBlock = Extract<ResolvedBlock, { type: 'screen' }>;
const middle = (values: number[]) => { const s = values.toSorted((a, b) => a - b); return s[s.length >> 1] ?? 0; };

export function ScreenBody({ block }: { block: ScreenBlock }) {
  const { rows, total, columns } = block.data!;
  const { view, query } = block.request;
  const words = inWords({ ...query, page: 1, pageSize: 25 });
  const found = <p className="mb-3 text-sm text-ink-soft"><span className="font-semibold text-ink">{total === 0 ? 'No company we cover fits.' : `${plural(total, 'company', 'companies')} ${total === 1 ? 'fits' : 'fit'}.`}</span> {words}{total > rows.length ? ` The first ${rows.length} are shown.` : ''}</p>;
  if (!rows.length) return found;
  const [x, y] = columns.map((k) => METRIC_BY_KEY.get(k)!);
  // Two different currencies never share an axis, so a mixed list of amounts stays a list.
  const plain = (d: typeof x | undefined) => d && (d.unit !== 'currency' || query.country !== 'ALL');
  if (view === 'scatter' && plain(x) && plain(y)) {
    const currency = query.country === 'US' ? 'USD' as const : 'INR' as const;
    const points = rows.map((r) => ({ id: r.instrument.id, label: shortName(r.instrument), x: r.values[x.key] ?? null, y: r.values[y.key] ?? null }));
    const measures = [{ name: x.label, unit: x.unit, currency }, { name: y.label, unit: y.unit, currency }] as const;
    return <>{found}<Switchable name={block.heading} table={pointsTable(block.heading, ...measures, points)} source="Latest full year of each company"><Scatter label={block.heading} points={points} x={measures[0]} y={measures[1]} height={280} /></Switchable></>;
  }
  return (
    <>
      {found}
      <div role="region" aria-label={block.heading} tabIndex={0} className="max-w-full overflow-x-auto">
        <table className="w-full border-separate border-spacing-0 text-sm">
          <caption className="sr-only">{block.heading}</caption>
          <thead><tr>
            <th scope="col" className="sticky-col sticky left-0 z-10 border-b border-rule-strong bg-paper py-2 pr-4 text-left font-semibold text-ink-soft">Company</th>
            {columns.map((k) => <th key={k} scope="col" className="border-b border-rule-strong py-2 pl-5 text-right font-semibold">{METRIC_BY_KEY.get(k)?.label ?? k}</th>)}
          </tr></thead>
          <tbody>{rows.map((r) => <Row key={r.instrument.id} row={r} columns={columns} all={rows} shaded={view === 'heatmap'} mixed={query.country === 'ALL'} />)}</tbody>
        </table>
      </div>
      <p className="mt-3 text-[13px] text-ink-faint">Latest full year of each company.{view === 'heatmap' ? ' Shades compare each figure with the middle of its column.' : ''}</p>
    </>
  );
}

function Row({ row, columns, all, shaded, mixed }: { row: ScreenRow; columns: readonly string[]; all: readonly ScreenRow[]; shaded: boolean; /** Rupees and dollars in one column have no common scale. */ mixed: boolean }) {
  const { instrument } = row;
  const currency = instrument.currency === 'USD' ? 'USD' : 'INR';
  return (
    <tr>
      <th scope="row" className="sticky-col sticky left-0 z-10 border-b border-rule bg-paper py-2.5 pr-4 text-left font-normal"><Link href={companyHref(instrument)} className={textLink}>{shortName(instrument)}</Link>{instrument.sector ? <span className="block text-[13px] text-ink-faint">{instrument.sector}</span> : null}</th>
      {columns.map((k) => {
        const v = row.values[k] ?? null;
        const unit = METRIC_BY_KEY.get(k)?.unit ?? 'ratio';
        const column = all.map((r) => r.values[k] ?? null);
        let style: CSSProperties | undefined;
        if (shaded && v !== null) {
          const known = column.flatMap((x) => x ?? []), mid = middle(known);
          const step = heatStep(v, mid, heatLimit(known, mid));
          style = { background: FILL[step], color: ink(step) };
        }
        return (
          <td key={k} style={style} className="tabular border-b border-rule py-2.5 pl-5 text-right whitespace-nowrap">
            {v === null ? <NotAvailable reason={row.reasons?.[k]} /> : shaded || (mixed && unit === 'currency') ? <span className="pr-2">{formatByUnit(v, unit, currency)}</span> : <CompareBar value={v} all={column} unit={unit} currency={currency} />}
          </td>
        );
      })}
    </tr>
  );
}
