import { amount } from '@/components/charts/amount';
import { metricTile } from '@/components/charts/metric-tile';
import { Sparkline } from '@/components/charts/sparkline';
import type { ChartColor } from '@/components/charts/types';
import { NotAvailable } from '@/components/data/not-available';
import type { ResolvedBlock } from '@/contracts';
import { COLORS, spanOf } from '@/features/company/figures';
import { formatPercent, shownUnit } from '@/lib/format';
import { endsDiffer, olderEnd } from '@/lib/ends';
import { Sources, type Names } from './block-body';

type TilesBlock = Extract<ResolvedBlock, { type: 'tiles' }>;
type Tile = NonNullable<TilesBlock['data']>['tiles'][number];

/** Direction only. Whether a move is good is for the reader to judge, so it has no colour. */
function moved(change: NonNullable<ReturnType<typeof metricTile>['change']>): string {
  const digits = change.digits ?? 1;
  if (Math.abs(change.value) < 0.5 / 10 ** digits) return 'No change in a year';
  const size = change.in === 'percent' ? formatPercent(Math.abs(change.value)) : `${Math.abs(change.value).toFixed(digits)} points`;
  return `${change.value > 0 ? '▲ Up' : '▼ Down'} ${size} in a year`;
}

/** "Not like for like" or "Check this". The whole sentence stands under the figures. */
export const leadOf = (caution: string) => `${caution.slice(0, caution.indexOf(':'))}, see below`;

/** `dated`: the figures of this block do not all end together, so each says its own year. */
function Figure({ tile, color, dated }: { tile: Tile; color: ChartColor; dated: boolean }) {
  const { definition } = tile.series;
  const t = metricTile(tile.series, color);
  return (
    <li className="flex min-w-0 flex-col border-t border-rule px-4 py-3 sm:border-l sm:px-5">
      <p className="text-sm text-ink-soft">{definition.label}</p>
      {t.value === null ? <p className="my-1"><NotAvailable reason={tile.reason} /></p> : <p className="mt-0.5 font-display text-[1.375rem] leading-tight font-semibold tracking-tight">{amount(t.value, shownUnit(definition.key, t.unit), t.currency)}</p>}
      {dated && t.value !== null && tile.series.latest ? <p className="mt-0.5 text-[13px] text-ink-soft">{spanOf(tile.series.latest)}</p> : null}
      {t.change && t.value !== null ? <p className="mt-0.5 text-[13px] text-ink-soft">{moved(t.change)}</p> : null}
      {t.value !== null && tile.series.latest?.caution ? <p className="mt-0.5 text-[13px] font-semibold text-warn">{leadOf(tile.series.latest.caution)}</p> : null}
      {t.value !== null ? <Sparkline values={t.history ?? []} label={`${definition.label} by year`} unit={shownUnit(definition.key, t.unit)} currency={t.currency} color={color} height={40} className="mt-auto w-full max-w-56" /> : null}
    </li>
  );
}

/** One company: its figures with thin lines between them. Several: a row for each, so a measure is read down its column. */
export function Tiles({ block, names }: { block: TilesBlock; names: Names }) {
  const { tiles } = block.data!;
  const groups = [...Map.groupBy(tiles, (t) => t.companyId)];
  const ends = tiles.flatMap((t) => (t.series.latest?.value != null ? [{ name: t.series.definition.label, company: names.company(t.companyId), provenance: t.series.latest.provenance, end: t.series.latest.periodEnd }] : []));
  const all = ends.map((e) => e.end), dated = endsDiffer(all);
  return (
    <>
      {groups.length > 1 ? <TileRows block={block} groups={groups} names={names} ends={all} /> : (
        // The outer lines are cut off, so only the ones between figures remain at any number of columns.
        <div className="overflow-hidden">
          <ul className="-mt-px -ml-4 grid grid-cols-2 sm:-ml-5 @2xl:grid-cols-3 @4xl:grid-cols-[repeat(var(--n),minmax(0,1fr))]" style={{ '--n': tiles.length > 6 ? 5 : tiles.length > 4 ? 3 : tiles.length } as React.CSSProperties}>
            {tiles.map((t) => <Figure key={t.series.definition.key} tile={t} dated={dated} color={(COLORS[t.series.definition.key] ?? 1) as ChartColor} />)}
          </ul>
        </div>
      )}
      <p className="mt-3"><Sources marked from={ends} /></p>
    </>
  );
}

function TileRows({ block, groups, names, ends }: { block: TilesBlock; groups: [string, Tile[]][]; names: Names; ends: readonly string[] }) {
  return (
    <div role="region" aria-label={block.heading} tabIndex={0} className="max-w-full overflow-x-auto">
      <table className="w-full border-separate border-spacing-0 text-left">
        <caption className="sr-only">{block.heading}</caption>
        <thead><tr>
          <th scope="col" className="sticky-col sticky left-0 z-10 border-b border-rule-strong bg-paper py-2 pr-4 text-sm font-semibold text-ink-soft">Company</th>
          {groups[0][1].map((t) => <th key={t.series.definition.key} scope="col" className="border-b border-rule-strong py-2 pl-4 text-sm font-semibold text-ink-soft">{t.series.definition.label}</th>)}
        </tr></thead>
        <tbody>
          {groups.map(([id, tiles], g) => (
            <tr key={id}>
              <th scope="row" className="sticky-col sticky left-0 z-10 border-b border-rule bg-paper py-3 pr-4 align-top font-semibold">{names.company(id)}</th>
              {tiles.map((t) => {
                const color = ((g % 7) + 1) as ChartColor, m = metricTile(t.series, color), older = olderEnd(m.asOf, ends);
                return (
                  <td key={t.series.definition.key} className="border-b border-rule py-3 pl-4 align-top whitespace-nowrap">
                    {m.value === null ? <NotAvailable reason={t.reason} /> : <><span className="tabular block font-semibold">{amount(m.value, shownUnit(t.series.definition.key, m.unit), m.currency)}</span>{older ? <span className="block text-[13px] text-ink-faint">{older}</span> : null}<Sparkline values={m.history ?? []} label={`${names.company(id)}, ${m.label} by year`} unit={shownUnit(t.series.definition.key, m.unit)} currency={m.currency} color={color} height={30} className="mt-0.5 w-20" /></>}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
