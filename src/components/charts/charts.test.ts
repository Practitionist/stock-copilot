import assert from 'node:assert/strict';
import { test } from 'node:test';
import { METRIC_BY_KEY, type MetricSeries } from '@/contracts';
import { fromMetrics } from './from-metrics.ts';
import { seriesTable } from './tables.ts';
import { tradingViewTarget } from './trading-view-symbols.ts';

const make = (key: string, points: [string, number | null][]): MetricSeries => {
  const history = points.map(([periodEnd, value]) => ({ key, periodType: 'ANNUAL' as const, periodEnd, value, currency: 'USD', status: value == null ? 'INSUFFICIENT_DATA' as const : 'OK' as const, reason: value == null ? 'Not reported.' : null, formulaVersion: 't', provenance: { source: 'test', sourceUrl: null, asOf: periodEnd, licence: 'TEST' as const } }));
  return { definition: METRIC_BY_KEY.get(key)!, history, latest: history.at(-1) ?? null };
};

test('a missing year keeps its place, with a reason', () => {
  const c = fromMetrics({ periodType: 'ANNUAL', series: [make('revenue', [['2021-03-31', 1], ['2023-03-31', 3], ['2024-03-31', null]]), make('net_income', [['2024-03-31', 9]])] });
  assert.deepEqual(c.periods.map((p) => p.short), ['2021', '2022', '2023', '2024']);
  assert.deepEqual(c.series[0]!.values, [1, null, 3, null]);
  assert.match(c.series[0]!.reasons![1]!, /no report/);
  assert.equal(c.series[0]!.reasons![3], 'Not reported.');
  assert.equal(c.source.asOf, '2024-03-31');
  assert.equal(c.currency, 'USD');
  const t = seriesTable({ caption: 't', periods: c.periods, series: c.series, unit: 'currency' });
  assert.equal(t.rows[0]!.label, 'Year to Mar 2024');
  assert.equal(t.rows[0]!.cells[0]!.text, 'Not available');
});
test('a period in another currency is left out rather than mixed in', () => {
  const s = make('revenue', [['2023-03-31', 900], ['2024-03-31', 10]]);
  s.history[0]!.currency = 'INR';
  const c = fromMetrics({ periodType: 'ANNUAL', series: [s] });
  assert.deepEqual(c.series[0]!.values, [null, 10]);
  assert.match(c.series[0]!.reasons![0]!, /reported in INR/);
});
test('52-week years that end on different days are not gaps', () => {
  const c = fromMetrics({ periodType: 'ANNUAL', series: [make('revenue', [['2022-09-24', 1], ['2023-09-30', 2], ['2024-09-28', 3]])] });
  assert.equal(c.periods.length, 3);
});
test('TradingView: NSE only through checked symbols, never embedded as NSE', () => {
  assert.equal(tradingViewTarget({ exchange: 'NSE', symbol: 'TCS' }).embed, 'BSE:TCS');
  assert.equal(tradingViewTarget({ exchange: 'NSE', symbol: 'M&M' }).embed, 'BSE:M_M');
  const other = tradingViewTarget({ exchange: 'NSE', symbol: 'SOMECO' });
  assert.equal(other.embed, null); assert.equal(other.page, 'https://www.tradingview.com/symbols/NSE-SOMECO/');
  assert.equal(tradingViewTarget({ exchange: 'NYSE', symbol: 'BRK-B' }).embed, 'NYSE:BRK.B');
});
