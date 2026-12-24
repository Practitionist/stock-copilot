import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { holds } from '../../components/charts/geometry/scale.ts';
import type { MetricPoint, MetricSeries } from '../../contracts/company.ts';
import { METRIC_BY_KEY } from '../../contracts/metrics.ts';
import { chartableCause, reasonFigures, trendOf, trendTable, type CheckedReason } from './figures.ts';

const series = (key: string, values: (number | null)[], currency: string | null = null): MetricSeries => {
  const history = values.map((value, i): MetricPoint => ({ key, periodType: 'ANNUAL', periodEnd: `${2022 + i}-03-31`, value, currency, status: value === null ? 'INSUFFICIENT_DATA' : 'OK', reason: value === null ? 'Not filed.' : null, formulaVersion: '1', provenance: null })).reverse();
  return { definition: METRIC_BY_KEY.get(key)!, history, latest: history[0]! };
};
const claim = (over: Partial<CheckedReason> = {}): CheckedReason => ({ text: 'Margin stays above 10%', kind: 'METRIC', metricKey: 'operating_margin', operator: 'GTE', threshold: 10, periodType: 'ANNUAL', ...over });

describe('trends', () => {
  it('keeps a missing year as a gap and says why in the table', () => {
    const trend = trendOf([series('revenue', [100, null, 120], 'INR'), series('net_income', [10, 11, 12], 'INR')])!;
    assert.deepEqual(trend.series[0]!.values, [100, null, 120]);
    const table = trendTable('t', [{ name: 'A', trend }, { name: 'B', trend: null }]);
    assert.deepEqual(table.columns, ['Company and figure', '2024', '2023', '2022']);
    assert.equal(table.rows.length, 2);
    assert.equal(table.rows[0]!.cells[1]!.reason, 'Not filed.');
  });
  it('is nothing when there are no figures', () => assert.equal(trendOf([]), null));
});

describe('a reason against its limit', () => {
  const margin = [series('operating_margin', [12, 11, 10])];
  it('treats the limit itself as holding for "at or above" and as broken for "above"', () => {
    assert.equal(holds(10, reasonFigures(claim(), margin)!.limit), true);
    assert.equal(holds(10, reasonFigures(claim({ operator: 'GT' }), margin)!.limit), false);
    assert.equal(holds(10, reasonFigures(claim({ operator: 'LT' }), margin)!.limit), false);
  });
  it('draws nothing for words, one reading, or a limit in another currency', () => {
    assert.equal(reasonFigures(claim({ kind: 'TEXT', metricKey: null }), margin), null);
    assert.equal(reasonFigures(claim(), [series('operating_margin', [12])]), null);
    assert.equal(reasonFigures(claim({ metricKey: 'revenue', text: 'Revenue stays above ₹100 crore' }), [series('revenue', [1, 2], 'USD')]), null);
  });
  it('picks the broken number reason before a weakening one', () => {
    const claims = [{ ...claim(), status: 'WEAKENING' as const }, { ...claim({ threshold: 20 }), status: 'BROKEN' as const }];
    assert.equal(chartableCause(claims)!.threshold, 20);
  });
});
