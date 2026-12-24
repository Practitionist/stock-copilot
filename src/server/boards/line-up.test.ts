import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Period, Series } from '../../components/charts/types.ts';
import type { BoardCompany, BoardPeriod, BoardSeries } from '../../contracts/board.ts';
import type { MetricPoint } from '../../contracts/company.ts';
import { METRIC_BY_KEY } from '../../contracts/metrics.ts';
import { ALPHA, BETA, DOLLAR } from '../../lib/board/testing.ts';
import { currencyNote, lineUp, type Entry } from './line-up.ts';

const provenance = { source: 't', sourceUrl: null, asOf: '2026-01-01', licence: 'TEST' as const };
const entry = (company: BoardCompany, ends: string[], periodType: 'ANNUAL' | 'QUARTER' = 'ANNUAL', key = 'roe'): Entry => ({
  company, reason: null,
  series: { definition: METRIC_BY_KEY.get(key)!, latest: null, history: ends.map((periodEnd, i): MetricPoint => ({ key, periodType, periodEnd, value: i, currency: null, status: 'OK', reason: null, formulaVersion: 't', provenance })) },
});
const order = [ALPHA.id, BETA.id];

describe('lining periods up', () => {
  it('fits the chart components as it is', () => {
    const series: Series = {} as BoardSeries, period: Period = {} as BoardPeriod; // checked by the compiler
    assert.ok(series && period);
  });
  it('gives years of 52 and 53 weeks a column each, though two of them end in one calendar year', () => {
    const r = lineUp([entry(ALPHA, ['2023-12-31', '2023-01-01', '2021-12-31']), entry(BETA, ['2023-12-31', '2022-12-31', '2021-12-31'])], { periodType: 'ANNUAL', count: 8 }, order);
    assert.deepEqual(r.periods.map((p) => p.short), ['2021', '2022', '2023']);
    assert.deepEqual(r.series[0].ends, ['2021-12-31', '2023-01-01', '2023-12-31']);
    assert.deepEqual(r.notes, []);
  });
  it('puts quarters that end in different months in the nearest column', () => {
    const r = lineUp([entry(ALPHA, ['2026-06-27', '2026-03-28'], 'QUARTER'), entry(BETA, ['2026-05-10', '2026-02-15'], 'QUARTER')], { periodType: 'QUARTER', count: 8 }, order);
    assert.deepEqual(r.series.map((s) => s.values), [[1, 0], [1, 0]]);
    assert.match(r.notes.join(), /quarters that ended closest/);
  });
  it('keeps to the span, colours companies by their place on the board, and names lines by what differs', () => {
    const r = lineUp([entry(BETA, ['2026-03-31', '2025-03-31', '2024-03-31']), entry(ALPHA, ['2026-03-31'])], { periodType: 'ANNUAL', count: 2 }, order);
    assert.deepEqual([r.periods.length, r.series.map((s) => [s.name, s.color])], [2, [['Beta', 2], ['Alpha', 1]]]);
    assert.deepEqual(lineUp([entry(ALPHA, ['2026-03-31']), entry(ALPHA, ['2026-03-31'], 'ANNUAL', 'roce')], { periodType: 'ANNUAL', count: 2 }, order).series.map((s) => s.name), ['ROE', 'ROCE']);
  });
  it('says which company reports in which currency', () => {
    assert.equal(currencyNote([ALPHA, BETA]), null);
    assert.match(currencyNote([ALPHA, DOLLAR])!, /Alpha in rupees, Dollar Tech in US dollars/);
  });
});
