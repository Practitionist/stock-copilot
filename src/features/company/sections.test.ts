import assert from 'node:assert/strict';
import test from 'node:test';
import type { FilingSummary, MetricPoint, MetricSeries } from '../../contracts/index.ts';
import { METRIC_BY_KEY } from '../../contracts/metrics.ts';
import { comparableReports, describeChange, direction, groupsFor, yearlyChanges } from './sections.ts';

const series = (key: string, values: [string, number | null][], periodType: 'ANNUAL' | 'QUARTER' = 'ANNUAL', currency: string | null = null): MetricSeries => {
  const history = values.map(([periodEnd, value]): MetricPoint => ({ key, periodType, periodEnd, value, currency, status: value === null ? 'INSUFFICIENT_DATA' : 'OK', reason: value === null ? 'Missing: capex.' : null, formulaVersion: 'v', provenance: null }));
  return { definition: METRIC_BY_KEY.get(key)!, latest: history[0], history };
};
test('changes are worded in the unit of the measure', () => {
  const of = (key: string, before: number, after: number) => describeChange({ series: series(key, []), before, after });
  assert.equal(of('operating_margin', 16.2, 11.8), 'down 4.4 points');
  assert.equal(of('revenue', 100, 112), 'up 12.0%');
  assert.equal(of('receivable_days', 40, 41), 'up 1 day');
  assert.equal(of('debt_to_equity', 0.5, 0.25), 'down 0.25');
  assert.equal(of('roe', 10, 10.01), 'no change');
});
test('a percentage is never given across zero', () => {
  const of = (before: number, after: number) => describeChange({ series: series('net_income', []), before, after });
  assert.equal(of(-10, 5), 'from a loss to a profit');
  assert.equal(of(10, -5), 'from a profit to a loss');
  assert.equal(of(-10, -5), 'up');
});
test('only measures present in both of the last two years are compared', () => {
  const found = yearlyChanges([series('revenue', [['2026-03-31', 2], ['2025-03-31', 1]]), series('roe', [['2026-03-31', 2], ['2024-03-31', 1]])]);
  assert.deepEqual(found.map((c) => c.series.definition.key), ['revenue']);
});
test('two years in different currencies are not compared', () => {
  const revenue = series('revenue', [['2026-03-31', 2], ['2025-03-31', 1]], 'ANNUAL', 'USD');
  assert.equal(yearlyChanges([revenue])[0].currency, 'USD');
  revenue.history[1].currency = 'INR';
  assert.deepEqual(yearlyChanges([revenue]), []);
});
test('a measure with no figures becomes a note, and an empty group disappears', () => {
  const groups = groupsFor([series('ocf', [['2026-03-31', 5]]), series('fcf', [['2026-03-31', null]]), series('debt_to_equity', [['2026-03-31', null]])], 'ANNUAL');
  assert.deepEqual(groups.map((g) => g.group), ['cash']);
  assert.deepEqual(groups[0].missing, [{ label: 'Free cash flow', reason: 'Missing: capex.' }]);
});
test('two readable reports for different years are needed to compare text', () => {
  const f = (id: string, periodEnd: string, over: Partial<FilingSummary> = {}): FilingSummary => ({ id, type: 'ANNUAL_REPORT', form: '10-K', title: id, periodEnd, filedAt: null, sourceUrl: null, status: 'INDEXED', isUpload: false, ...over });
  assert.equal(comparableReports([]), null);
  assert.equal(comparableReports([f('a', '2026-03-31'), f('b', '2026-03-31'), f('u', '2025-03-31', { isUpload: true })]), null);
  const pair = comparableReports([f('old', '2025-03-31'), f('new', '2026-03-31')]);
  assert.deepEqual([pair?.older.id, pair?.newer.id], ['old', 'new']);
});

test('bad loans, margins and the like are judged and told to the second decimal, other percentages as before', () => {
  const of = (key: string, before: number, after: number) => { const c = { series: series(key, []), before, after, currency: null, beforeEnd: '', afterEnd: '' }; return [direction(c), describeChange(c)]; };
  assert.deepEqual(of('gross_npa', 1.33, 1.15), ['fell', 'down 0.18 points']);
  assert.deepEqual(of('nim', 4.3, 4.35), ['rose', 'up 0.05 points']);
  assert.deepEqual(of('net_npa', 0.4, 0.44), ['flat', 'up 0.04 points']);
  assert.deepEqual(of('net_npa', 0.4, 0.4), ['flat', 'no change']);
  assert.deepEqual(of('casa', 34.8, 34.4), ['flat', 'down 0.4 points']);
});
