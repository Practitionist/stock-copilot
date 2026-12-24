import assert from 'node:assert/strict';
import { test } from 'node:test';
import { annualTrend, bySector, figuresFrom, hrefFor, parseView, sectorColor, type YearLine } from './view.ts';

const line = (year: number, revenue: number | null, more: Partial<YearLine> = {}): YearLine => ({ periodEnd: `${year}-03-31`, currency: 'INR', revenue, netIncome: null, breaks: [], ...more });

test('choices round-trip through the address', () => {
  const view = parseView({ q: '  wipro ', market: 'IN', kind: 'banks', data: 'all', page: '3' });
  assert.deepEqual(view, { q: 'wipro', market: 'IN', banks: true, withData: false, page: 3 });
  assert.equal(hrefFor(view), '/companies?q=wipro&market=IN&kind=banks&data=all&page=3');
  assert.equal(hrefFor(parseView({})), '/companies');
});
test('unknown choices fall back', () => {
  assert.deepEqual(parseView({ market: 'UK', page: '-4', q: ['a', 'b'] }), { q: '', market: null, banks: false, withData: true, page: 1 });
  assert.equal(parseView({ page: '999999' }).page, 2000);
});
test('a missing year keeps its place', () => {
  assert.deepEqual(annualTrend([line(2025, 30), line(2022, 10), line(2023, 20)], 'revenue'), { values: [10, 20, null, 30], latest: 30 });
});
test('only the newest years are kept', () => {
  assert.deepEqual(annualTrend([2019, 2020, 2021, 2022].map((y) => line(y, y)), 'revenue', 2).values, [2021, 2022]);
});
test('a change of definition or currency is not joined up', () => {
  const lines = [line(2022, 1), line(2023, 2, { breaks: ['revenue'] }), line(2024, 3)];
  assert.deepEqual(annualTrend(lines, 'revenue').values, [null, 2, 3]);
  assert.deepEqual(annualTrend([line(2023, 1, { currency: 'USD' }), line(2024, 2)], 'revenue').values, [null, 2]);
});
test('no reports means no trend', () => assert.deepEqual(annualTrend([], 'revenue'), { values: [], latest: null }));
test('sources are named plainly', () => {
  assert.equal(figuresFrom('sec-edgar:companyfacts'), 'US company filings (SEC)');
  assert.equal(figuresFrom('Annual report filed in the US (Form 20-F), US GAAP accounts'), 'US annual report (20-F), US GAAP');
  assert.equal(figuresFrom('A licensed source'), 'A licensed source');
});
test('sectors group in arrival order and keep one colour', () => {
  const groups = bySector([{ sector: 'B', id: 1 }, { sector: null, id: 2 }, { sector: 'B', id: 3 }]);
  assert.deepEqual(groups.map((g) => [g.sector, g.rows.map((r) => r.id)]), [['B', [1, 3]], ['Sector not recorded', [2]]]);
  assert.equal(sectorColor('Technology'), 6);
  assert.equal(sectorColor('Mining'), 'mute');
});
