import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { MetricPoint } from '../../contracts/company.ts';
import type { StatementLines } from '../../contracts/services.ts';
import { cautionsAmong, cautionsOfYears, mergerBreaks, withCautions, type YearBreak } from './comparable.ts';

const point = (key: string, year: number, value: number | null): MetricPoint => ({ key, periodType: 'ANNUAL', periodEnd: `${year}-03-31`, value, currency: 'INR', status: 'OK', reason: null, formulaVersion: 'x', provenance: null });
const said = (points: MetricPoint[], breaks: YearBreak[] = []) => withCautions(points, breaks).filter((p) => p.caution).map((p) => `${p.key} ${p.periodEnd.slice(0, 4)}`);
const YEARS = [2021, 2022, 2023, 2024, 2025, 2026];
const every = (key: string, value = 10) => YEARS.map((y) => point(key, y, value));

describe('a merger that is known', () => {
  const merger = mergerBreaks([{ on: '2023-07-01', name: 'the merger with A in July 2023' }], '2026-03-31');
  it('is said beside the year it falls in and the next, whose comparison starts from a part year', () => {
    assert.deepEqual(merger.map((b) => [b.end, b.partYear]), [['2024-03-31', true]]);
    assert.deepEqual(said(every('revenue_growth_yoy'), merger), ['revenue_growth_yoy 2024', 'revenue_growth_yoy 2025']);
    assert.deepEqual(said(every('profit_growth_yoy'), merger), ['profit_growth_yoy 2024', 'profit_growth_yoy 2025']);
    assert.match(withCautions(every('revenue_growth_yoy'), merger)[3].caution!, /^Not like for like: the merger with A in July 2023 added another business/);
  });
  it('is said beside growth over several years as long as they cross it', () => assert.deepEqual(said(every('revenue_cagr_3y'), merger), ['revenue_cagr_3y 2024', 'revenue_cagr_3y 2025', 'revenue_cagr_3y 2026']));
  it('is not said beside a margin, a quarter or a year with no figure', () => {
    assert.deepEqual(said([...every('net_margin'), { ...point('revenue_growth_yoy', 2024, 5), periodType: 'QUARTER' }, point('revenue_growth_yoy', 2024, null)], merger), []);
  });
  it('is found also when that year itself is not among the figures', () => assert.deepEqual(said([point('revenue_cagr_3y', 2026, 30), point('revenue_cagr_3y', 2025, 30)], mergerBreaks([{ on: '2023-07-01', name: 'm' }], '2026-03-31')), ['revenue_cagr_3y 2026', 'revenue_cagr_3y 2025']));
  it('a merger before or after every year shown changes nothing', () => assert.deepEqual(said(every('revenue_growth_yoy'), mergerBreaks([{ on: '2030-01-01', name: 'x' }, { on: '2010-01-01', name: 'y' }], '2024-03-31')), []));
});

describe('a jump that nothing explains', () => {
  const sales = (...values: number[]) => values.map((v, i) => point('revenue', 2022 + i, v));
  it('is pointed at from the amounts or the growth, up by half or down by a third, with no reason given', () => {
    assert.deepEqual(said(sales(100, 149, 200)), []);
    assert.deepEqual(said(sales(100, 150)), ['revenue 2023']);
    assert.deepEqual(said(sales(150, 100)), ['revenue 2023']);
    assert.deepEqual(said([point('revenue_growth_yoy', 2024, 100.07)]), ['revenue_growth_yoy 2024']);
    const { caution } = withCautions([point('revenue_growth_yoy', 2024, 100.07)], [])[0];
    assert.match(caution!, /^Check this: revenue rose 100% in the year to .*2024.*do not say why/);
  });
  it('is not said when the merger already is, nor about profit', () => {
    const merger = mergerBreaks([{ on: '2023-07-01', name: 'the merger' }], '2023-03-31');
    assert.doesNotMatch(JSON.stringify(withCautions([...sales(100, 100, 200)], merger)), /Check this/);
    assert.deepEqual(said([point('net_income', 2023, 10), point('net_income', 2024, 90), point('profit_growth_yoy', 2024, 800)]), []);
  });
  it('reaches growth over several years through the year it is in', () => assert.deepEqual(said([...sales(100, 100, 210, 220, 230), point('revenue_cagr_3y', 2026, 30), point('revenue_cagr_3y', 2025, 30)]), ['revenue 2024', 'revenue_cagr_3y 2026', 'revenue_cagr_3y 2025']));
});

it('an amount alone needs no word, growth always does', () => {
  const breaks: YearBreak[] = [{ end: '2024-03-31', text: 'why', items: ['revenue'], partYear: false }];
  assert.deepEqual(cautionsAmong(withCautions([point('revenue', 2024, 5)], breaks)), []);
  assert.deepEqual(cautionsAmong(withCautions([point('revenue', 2024, 5), point('revenue', 2023, 5)], breaks)), ['why']);
  assert.deepEqual(cautionsAmong(withCautions([point('revenue_growth_yoy', 2024, 5)], breaks)), ['why']);
  assert.deepEqual(cautionsAmong(withCautions([point('profit_growth_yoy', 2024, 5)], breaks)), []);
});

describe('which breaks lie between the figures shown', () => {
  const at = (year: number, items: YearBreak['items'] = null, partYear = false): YearBreak => ({ end: `${year}-03-31`, text: `break ${year}`, items, partYear });
  const line = (year: number, values: Partial<StatementLines['values']>, periodType: 'ANNUAL' | 'QUARTER' = 'ANNUAL') => ({ periodType, periodEnd: `${year}-03-31`, currency: 'INR', values: values as StatementLines['values'] });
  const lines = [2026, 2025, 2024, 2023, 2022, 2021].map((y) => line(y, { revenue: 100, operatingCashFlow: 10, capex: 5, totalAssets: 500 }));
  it('free cash flow rests on what is spent as well', () => {
    assert.deepEqual(said([point('fcf', 2025, 5), point('ocf', 2025, 5)], [at(2025, ['capex'])]), ['fcf 2025']);
    assert.deepEqual(said([point('fcf', 2025, 5), point('ocf', 2025, 5)], [at(2025, ['operatingCashFlow'])]), ['fcf 2025', 'ocf 2025']);
  });
  it('two years with the break between them, though its own year is not shown', () => {
    assert.deepEqual(cautionsAmong(withCautions([point('revenue', 2026, 5), point('revenue', 2023, 5)], [at(2024)])), ['break 2024']);
    assert.deepEqual(cautionsOfYears([lines[0], lines[3]], [at(2024)], ['revenue']), ['break 2024']);
  });
  it('for the rows on screen: a break in one line is said under that line and what is made of it', () => {
    const only = (rows: string[]) => cautionsOfYears(lines, [at(2024, ['operatingCashFlow'])], rows);
    assert.deepEqual([only(['operatingCashFlow']), only(['freeCashFlow']), only(['revenue', 'capex'])], [['break 2024'], ['break 2024'], []]);
  });
  it('for the years on screen, while hidden years still tell a jump', () => {
    const ends = ['2023-03-31', '2024-03-31', '2025-03-31', '2026-03-31'];
    assert.deepEqual(cautionsOfYears(lines, [at(2022), at(2023), at(2024)], ['revenue'], ends), ['break 2024']);
    assert.deepEqual(cautionsOfYears(lines.map((l, i) => (i < 3 ? { ...l, values: { ...l.values, revenue: 300 } } : l)), [], ['revenue'], ends).length, 1);
  });
  it('a balance has the other business in it from the first year end on, sales only from the first full year', () => {
    const later = [lines[0], lines[1], lines[2]];
    assert.deepEqual([cautionsOfYears(later, [at(2024, null, true)], ['revenue']), cautionsOfYears(later, [at(2024, null, true)], ['totalAssets'])], [['break 2024'], []]);
  });
  it('says nothing about quarters', () => assert.deepEqual(cautionsOfYears([line(2026, { revenue: 1 }, 'QUARTER'), line(2022, { revenue: 9 }, 'QUARTER')], [at(2024)], ['revenue']), []));
});
