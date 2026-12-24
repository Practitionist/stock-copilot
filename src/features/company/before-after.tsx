import { amount } from '@/components/charts/amount';
import { ChartFrame } from '@/components/charts/chart-frame';
import { cell } from '@/components/charts/tables';
import { colorVar } from '@/components/charts/types';
import { DataGapNote } from '@/components/data/notes';
import type { CompanyView, StatementLines } from '@/contracts';
import { formatPeriod } from '@/lib/format';
import { COLORS } from './figures';
import { describeChange, yearlyChanges, type Change } from './sections';
import { bankLines } from './tiles';

/** Which way it moved, never whether that is good. A move too small to matter is not called either. */
function direction(c: Change): 'rose' | 'fell' | 'flat' {
  const size = Math.abs(c.after - c.before);
  const small = c.series.definition.unit === 'percent' ? size < 0.5 : c.before !== 0 && size / Math.abs(c.before) < 0.01;
  return small ? 'flat' : c.after > c.before ? 'rose' : 'fell';
}
/** Two bars to one scale of their own: the length of the second against the first is the change. */
function Pair({ c }: { c: Change }) {
  const top = Math.max(c.before, c.after);
  if (c.before < 0 || c.after < 0 || top === 0) return <p className="text-[13px] text-ink-faint">One of the two years is a loss, so bars would mislead.</p>;
  const color = COLORS[c.series.definition.key] ?? 'ink';
  return (
    <div aria-hidden className="space-y-1">
      <span className="viz-grow-x block h-2.5 min-w-px rounded-r-[2px]" style={{ width: `${(100 * c.before) / top}%`, background: 'var(--viz-mute)' }} />
      <span className="viz-grow-x block h-2.5 min-w-px rounded-r-[2px]" style={{ width: `${(100 * c.after) / top}%`, background: colorVar(color) }} />
    </div>
  );
}
export function BeforeAfter({ company, name, annual }: { company: CompanyView; name: string; annual: readonly StatementLines[] }) {
  const rows = yearlyChanges(company.instrument.entityType === 'BANK' || company.instrument.entityType === 'NBFC' ? [...company.metrics, ...bankLines(annual)] : company.metrics);
  if (rows.length === 0) return <DataGapNote title="Not available" gaps="We need two yearly reports in a row to compare, and we do not hold them for this company." />;
  const { beforeEnd, afterEnd } = rows[0]!;
  const show = (c: Change, v: number) => amount(v, c.series.definition.unit, c.currency === 'USD' ? 'USD' : 'INR');
  const [rose, fell, flat] = (['rose', 'fell', 'flat'] as const).map((w) => rows.filter((r) => direction(r) === w).length);
  const caption = `${name}, year to ${formatPeriod(afterEnd)} against year to ${formatPeriod(beforeEnd)}`;
  const currency = rows.find((r) => r.currency)?.currency === 'USD' ? 'USD' : 'INR';
  const newest = company.metrics.flatMap((m) => m.history).find((p) => p.periodEnd === afterEnd && p.periodType === 'ANNUAL' && p.provenance)?.provenance;
  return (
    <ChartFrame title={`${rose} of ${rows.length} measures rose, ${fell} fell${flat ? `, ${flat} barely moved` : ''}`} subtitle={<span className="flex flex-wrap items-center gap-x-5 gap-y-1"><span className="inline-flex items-center gap-2"><span aria-hidden className="h-2.5 w-6 rounded-r-[2px] bg-viz-mute" />Year to {formatPeriod(beforeEnd)}</span><span className="inline-flex items-center gap-2"><span aria-hidden className="h-2.5 w-6 rounded-r-[2px] bg-viz-1" />Year to {formatPeriod(afterEnd)}</span></span>}
      source={{ name: newest?.source ?? null, url: newest?.sourceUrl, asOf: afterEnd }}
      note="Each pair of bars has its own scale, so compare within a pair, not between pairs."
      table={{ caption, columns: ['Measure', formatPeriod(beforeEnd), formatPeriod(afterEnd), 'Change'], rows: rows.map((r) => ({ label: r.series.definition.label, cells: [cell(r.before, r.series.definition.unit, currency), cell(r.after, r.series.definition.unit, currency), { text: describeChange(r) }] })) }}>
      <ul className="grid gap-x-12 md:grid-cols-2">
        {rows.map((r) => (
            <li key={r.series.definition.key} className="border-t border-rule py-3">
              <p className="flex flex-wrap items-baseline justify-between gap-x-3"><span className="font-semibold">{r.series.definition.label}</span><span className="text-sm font-semibold">{describeChange(r).replace(/^./, (x) => x.toUpperCase())}</span></p>
              <div className="mt-1.5 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3"><Pair c={r} /><p className="tabular text-right text-sm leading-[1.15rem] whitespace-nowrap"><span className="block text-ink-soft">{show(r, r.before)}</span><span className="block font-semibold">{show(r, r.after)}</span></p></div>
            </li>
        ))}
      </ul>
    </ChartFrame>
  );
}
