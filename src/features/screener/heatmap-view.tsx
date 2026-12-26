import Link from 'next/link';
import { Fragment } from 'react';
import { ChartFrame } from '@/components/charts/chart-frame';
import { heatLimit, heatStep } from '@/components/charts/geometry/marks';
import { FILL, ink } from '@/components/charts/heatmap';
import { cell } from '@/components/charts/tables';
import { Pagination } from '@/components/ui/pagination';
import { amountCurrency, METRIC_BY_KEY, type ScreenQuery } from '@/contracts';
import { companyHref } from '@/features/settings/links';
import { formatByUnit } from '@/lib/format';
import type { MatchRow } from '@/server/screener';
import { Gap, gapText } from './gaps';
import { GROUP_MIN, NO_SECTOR, sectorMiddles, type Look } from './look';
import { ChooseMeasures } from './measure-controls';
import { hrefForQuery } from './url';

/** As many rows as can be read before the column headings are out of mind. */
const PAGE = 40;

/** Companies by sector against measures. Colour compares a company with the middle of its own sector, never with another sector. */
export function HeatmapView({ query, look, columns, rows, total }: { query: ScreenQuery; look: Look; columns: readonly string[]; rows: readonly MatchRow[]; total: number }) {
  const middles = sectorMiddles(rows, columns);
  const middleOf = (r: MatchRow, k: string) => middles.get(r.sector ?? NO_SECTOR)?.[k] ?? null;
  // One strength of colour per column, whatever the sector, so equal shades mean equal distances.
  const limits = Object.fromEntries(columns.map((k) => [k, heatLimit(rows.flatMap((r) => { const v = r.values[k], m = middleOf(r, k); return v === null || !m ? [] : [v - m.value]; }))]));
  // Every amount shown is in the currency of the screen, whichever one the share trades in.
  const amounts = amountCurrency(query);
  const pageCount = Math.ceil(rows.length / PAGE);
  const page = Math.min(query.page, Math.max(1, pageCount));
  const shown = rows.slice((page - 1) * PAGE, page * PAGE);
  const groups = [...Map.groupBy(shown, (r) => r.sector ?? NO_SECTOR)];
  const sizes = Map.groupBy(rows, (r) => r.sector ?? NO_SECTOR);
  const measure = (k: string) => METRIC_BY_KEY.get(k)!;
  const table = {
    caption: 'Companies by sector', columns: ['Company', 'Sector', ...columns.map((k) => measure(k).label)],
    rows: shown.map((r) => ({ label: r.name, cells: [{ text: r.sector ?? NO_SECTOR }, ...columns.map((k) => { const gap = r.values[k] === null ? gapText(k, r.entityType) : null; return gap ? { text: gap } : cell(r.values[k], measure(k).unit, amounts ?? r.currency, 'Not in the filings we hold.'); })] })),
  };
  return (
    <>
      <ChooseMeasures query={query} look={look} columns={columns} />
      <ChartFrame title="How each company compares with its sector" subtitle="Latest yearly figures. Colour shows the distance from the middle company of the same sector." table={table} source={{ name: null }}
        note={`Blue is higher and orange is lower, which is not the same as better or worse: less debt is lower too. A sector needs ${GROUP_MIN} companies with a figure before it is shaded.${total > rows.length ? ` These are the first ${rows.length} of ${total} matches. Add a condition to see the rest.` : ''}`}>
        <div className="viz">
          <div role="region" aria-label="Companies by sector" tabIndex={0} className="max-w-full overflow-x-auto">
            <table className="w-full table-fixed border-separate border-spacing-[2px] text-[13px] sm:text-sm" style={{ minWidth: `${9 + columns.length * 5.5}rem` }}>
              <caption className="sr-only">Companies by sector, shaded by distance from the middle of the sector</caption>
              <thead><tr><th scope="col" className="sticky-col sticky left-0 z-10 w-36 bg-paper pb-1 text-left align-bottom font-normal text-ink-soft sm:w-52">Company</th>{columns.map((k) => <th key={k} scope="col" className="pb-1 text-center align-bottom leading-tight font-normal text-ink-soft">{measure(k).label}</th>)}</tr></thead>
              <tbody>
                {groups.map(([sector, mine], g) => {
                  const size = sizes.get(sector)!.length;
                  return (
                    <Fragment key={sector}>
                      <tr>
                        <th scope="colgroup" className="sticky-col sticky left-0 z-10 bg-paper pt-4 pb-1 text-left leading-tight font-semibold">{sector}{g === 0 && page > 1 && mine.length < size ? ' (continued)' : ''}<span className="block text-[13px] font-normal text-ink-faint">{size < GROUP_MIN ? `${size} here, too few to shade` : `${size} companies`}</span></th>
                        {columns.map((k) => { const m = middles.get(sector)?.[k]; return <td key={k} className="tabular pb-1 text-center align-bottom text-[13px] text-ink-faint">{m ? <>{formatByUnit(m.value, measure(k).unit, amounts ?? mine[0].currency)}<span className="block leading-tight">middle of {m.count}</span></> : null}</td>; })}
                      </tr>
                      {mine.map((r) => (
                        <tr key={r.id}>
                          <th scope="row" className="sticky-col sticky left-0 z-10 bg-paper pr-2 text-left leading-tight font-normal"><Link href={companyHref(r)} className="inline-flex min-h-8 items-center text-pen hover:underline">{r.name}</Link></th>
                          {columns.map((k) => {
                            const v = r.values[k];
                            if (v === null) return <td key={k} className="h-10 rounded-[3px] border border-dashed border-rule-strong text-center"><Gap metricKey={k} kind={r.entityType} reason={measure(k).unit === 'currency' ? 'Not in the filings we hold, or reported in another currency.' : null} /></td>;
                            const m = middleOf(r, k);
                            const step = m ? heatStep(v, m.value, limits[k]) : 0;
                            return <td key={k} className="tabular h-10 rounded-[3px] text-center font-semibold" style={{ background: FILL[step], color: ink(step) }}>{formatByUnit(v, measure(k).unit, amounts ?? r.currency)}</td>;
                          })}
                        </tr>
                      ))}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-3 flex flex-wrap items-center gap-2 text-[13px] text-ink-soft">Lower than its sector<span aria-hidden className="flex gap-[2px]">{([-3, -2, -1, 0, 1, 2, 3] as const).map((s) => <span key={s} className="h-2.5 w-6 first:rounded-l-[3px] last:rounded-r-[3px]" style={{ background: FILL[s] }} />)}</span>Higher than its sector</p>
        </div>
      </ChartFrame>
      <Pagination page={page} pageCount={pageCount} hrefFor={(to) => hrefForQuery({ ...query, page: to }, look)} />
    </>
  );
}
