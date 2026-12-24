import { BarSeries } from '@/components/charts/bar-series';
import { ChartFrame } from '@/components/charts/chart-frame';
import { CompareBar } from '@/components/charts/compare-bar';
import { Dial, DIAL_SCALES } from '@/components/charts/dial';
import { LineArea } from '@/components/charts/line-area';
import { buildFlow, MoneyFlow } from '@/components/charts/money-flow';
import { ScatterPicker } from '@/components/charts/scatter-picker';
import type { ScatterPoint } from '@/components/charts/scatter';
import { Sparkline } from '@/components/charts/sparkline';
import { eventsTable, flowTable, partsTable, pointsTable, seriesTable } from '@/components/charts/tables';
import { Timeline, type TimelineEvent } from '@/components/charts/timeline';
import { Treemap, type TreeItem } from '@/components/charts/treemap';
import type { Series } from '@/components/charts/types';

const NONE = { name: null, asOf: null };
const years = [2020, 2021, 2022, 2023, 2024, 2025].map((y) => ({ label: `Year ${y}`, short: String(y) }));
const one = (name: string, values: (number | null)[], more: Partial<Series> = {}): Series => ({ id: name, name, values, reasons: values.map((v) => (v == null ? 'Left empty on purpose.' : null)), ...more });
const letters = 'ABCDEFGHIJKLMNOPQRSTUVWX'.split('');
const POINTS: ScatterPoint[] = letters.map((l, i) => ({ id: l, label: `Sample ${l}`, x: i === 5 ? null : 8 + ((i * 37) % 41), y: 4 + ((i * 53) % 34) - (i % 7 === 0 ? 9 : 0), group: i % 3 }));
const XM = { name: 'Return on equity', unit: 'percent' as const };
const YM = { name: 'Sales growth', unit: 'percent' as const };
const ITEMS: TreeItem[] = [['Sample bank', 420, 1, 'Intact'], ['Sample software', 310, 2, 'Watch'], ['Sample cement', 160, 3, 'Intact'], ['Sample drugs', 120, 4, 'Broken'], ['Sample cars', 90, 5, 'Intact'], ['Sample paint', 60, 6, 'Intact'], ['Sample tea', 22, 7, 'Watch'], ['Sample unpriced', null, 1, 'Intact']]
  .map(([label, v, color, tag]) => ({ id: label as string, label: label as string, value: v == null ? null : (v as number) * 1e5, color: color as TreeItem['color'], tag: tag as string }));
const CHECKS: TimelineEvent[] = [
  { id: '1', date: '2024-05-02', title: 'Annual results', status: 'Intact', tone: 'up' }, { id: '2', date: '2024-08-01', title: 'June quarter results', status: 'Intact', tone: 'up' },
  { id: '3', date: '2024-11-04', title: 'September quarter results', status: 'Watch', tone: 'warn' }, { id: '4', date: '2024-11-12', title: 'You edited a reason', status: 'Edited', tone: 'mute' },
  { id: '5', date: '2025-05-06', title: 'Annual results', status: 'Broken', tone: 'down' },
];
const LOSS = buildFlow({ revenue: 80e7, costOfRevenue: 62e7, operatingProfit: -14e7, interest: 6e7, tax: 0, netProfit: -18e7 });

const CASES: { title: string; series: Series[]; kind: 'bar' | 'line'; mode?: 'stacked' }[] = [
  { title: 'A missing year is a gap, not a zero', kind: 'bar', series: [one('Profit', [12e7, 15e7, null, 9e7, 14e7, 18e7])] },
  { title: 'A line stops at a gap', kind: 'line', series: [one('Margin', [12, 14, null, 15, null, 18])] },
  { title: 'Every year a loss', kind: 'bar', series: [one('Profit', [-3e7, -9e7, -14e7, -6e7, -4e7, -2e7], { color: 2 })] },
  { title: 'Profit and loss, stacked by business', kind: 'bar', mode: 'stacked', series: [one('Shops', [5e7, 6e7, 7e7, 9e7, 9e7, 11e7]), one('Online', [-6e7, -4e7, -2e7, 1e7, 3e7, 5e7])] },
  { title: 'One year only', kind: 'line', series: [one('Margin', [null, null, null, null, null, 18])] },
  { title: 'The same every year', kind: 'line', series: [one('Margin', [15, 15, 15, 15, 15, 15])] },
  { title: 'Very large amounts', kind: 'bar', series: [one('Revenue', [6.1e12, 5.4e12, 7.9e12, 9.7e12, 9.9e12, 10.7e12])] },
  { title: 'Lines that cross', kind: 'line', series: [one('North', [10, 14, 16, 18, 21, 22]), one('South', [22, 20, 19, 18, 20, 21.6]), one('East', [6, 7, 9, 8, 9, 12]), one('West', [15, 13, 14, 13, 14, 15])] },
];

/** Shapes the two real companies do not have. Every one is marked as made up. */
export function EdgeCases() {
  return (
    <>
      <h2 className="mt-16 mb-5 border-t border-rule pt-8 text-2xl">Shape-only examples</h2>
      <div className="grid gap-x-12 gap-y-14 lg:grid-cols-2">
        {CASES.map((c) => {
          const unit = c.kind === 'bar' ? 'currency' as const : 'percent' as const;
          return (
            <ChartFrame key={c.title} example title={c.title} source={NONE} table={seriesTable({ caption: c.title, periods: years, series: c.series, unit })}>
              {c.kind === 'bar' ? <BarSeries label={c.title} periods={years} series={c.series} unit={unit} mode={c.mode} height={220} /> : <LineArea label={c.title} periods={years} series={c.series} unit={unit} height={220} />}
            </ChartFrame>
          );
        })}
        <ChartFrame example className="lg:col-span-2" title="Pick companies to compare" subtitle="Sales growth against return on equity" source={NONE} table={pointsTable('Sample companies', XM, YM, POINTS)}>
          <ScatterPicker label="Sample companies" points={POINTS} x={XM} y={YM} groups={[{ name: 'Banks' }, { name: 'Software' }, { name: 'Consumer' }]} defaultSelected={['C', 'K']} />
        </ChartFrame>
        <ChartFrame example className="lg:col-span-2" title="What a portfolio is made of" subtitle="Size is current value" source={NONE} table={partsTable('Sample portfolio', ITEMS.map((i) => ({ name: i.label, value: i.value })), 'currency')}>
          <Treemap label="Sample portfolio" items={ITEMS} unit="currency" tagName="Thesis" />
        </ChartFrame>
        {'flow' in LOSS ? <ChartFrame example className="lg:col-span-2" title="A year of losses" source={NONE} note={LOSS.flow.notes.join(' ')} table={flowTable('Sample loss', LOSS.flow, 'INR')}><MoneyFlow label="Sample loss" flow={LOSS.flow} currency="INR" height={300} /></ChartFrame> : null}
        <ChartFrame example title="Checks on a thesis" source={NONE} table={eventsTable('Sample checks', CHECKS)}><Timeline label="Sample checks" events={CHECKS} /></ChartFrame>
        <div>
          <p className="mb-3 text-[13px] font-semibold text-pen">Example with made-up figures</p>
          <table className="w-full text-sm"><tbody>{[[12, 'Sample A'], [-7, 'Sample B'], [31, 'Sample C'], [null, 'Sample D']].map(([v, n]) => (
            <tr key={n} className="border-b border-rule"><th scope="row" className="py-2 text-left font-normal">{n}</th><td><Sparkline label={`${n} trend`} values={v == null ? [null, 2, null] : [3, 5, null, 4, 7, v as number]} unit="percent" /></td><td className="w-1/2 py-2"><CompareBar value={v as number | null} all={[12, -7, 31]} marker={12} unit="percent" /></td></tr>))}</tbody></table>
        </div>
        <div className="grid gap-8 sm:grid-cols-3 lg:col-span-2">
          <Dial label="Example: high Beneish" value={-0.9} scale={DIAL_SCALES.beneish} /><Dial label="Example: beyond the scale" value={11.4} scale={DIAL_SCALES.altman} /><Dial label="Example: missing" value={null} reason="The balance sheet does not split current items." scale={DIAL_SCALES.piotroski} />
        </div>
      </div>
    </>
  );
}
