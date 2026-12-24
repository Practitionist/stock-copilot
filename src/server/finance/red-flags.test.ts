import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ComputedMetric } from '../../contracts/services.ts';
import { computeMetrics } from './compute.ts';
import { detectRedFlags, detectRestatements } from './red-flags.ts';
import { GENERAL, lender, period } from './testing/fixtures.ts';

const row = (key: string, periodEnd: string, value: number | null, periodType: ComputedMetric['periodType'] = 'ANNUAL'): ComputedMetric =>
  ({ key, periodType, periodEnd, value, status: value === null ? 'INSUFFICIENT_DATA' : 'OK', missing: [], formulaVersion: 't', inputs: { statementIds: [], items: [] } });
const years = (key: string, values: (number | null)[]) => values.map((v, i) => row(key, `${2026 - values.length + i}-03-31`, v));
const found = (metrics: ComputedMetric[], entity: 'GENERAL' | 'BANK' = 'GENERAL') => detectRedFlags(metrics, entity).map((f) => [f.id.split(':')[0], f.severity]);

describe('detectRedFlags', () => {
  it('raises nothing for the healthy examples or for no data', () => {
    assert.deepEqual(detectRedFlags(computeMetrics(GENERAL), 'GENERAL'), []);
    assert.deepEqual(detectRedFlags(computeMetrics(lender('BANK')), 'BANK'), []);
    assert.deepEqual(detectRedFlags([], 'GENERAL'), []);
  });
  it('compares three years of cash with three years of profit', () => {
    const profit = years('net_income', [100, 100, 100]);
    assert.deepEqual(found([...profit, ...years('ocf', [70, 70, 70])]), []); // 210 / 300 = 70%
    assert.deepEqual(found([...profit, ...years('ocf', [100, 60, 40])]), [['cash-behind-profit', 'WATCH']]); // 67%
    assert.deepEqual(found([...profit, ...years('ocf', [50, 20, 30])]), [['cash-behind-profit', 'SERIOUS']]); // 33%
    assert.deepEqual(found([...profit, ...years('ocf', [50, null, 30])]), []); // a year is missing
    assert.deepEqual(found([...years('net_income', [-100, 10, 20]), ...years('ocf', [1, 1, 1])]), []); // no profit to compare with
  });
  it('needs both a percentage and a number of days', () => {
    assert.deepEqual(found(years('receivable_days', [50, 60])), [['receivables-outpacing-sales', 'WATCH']]); // +20%, +10 days
    assert.deepEqual(found(years('receivable_days', [50, 59])), []);
    assert.deepEqual(found(years('receivable_days', [10, 14])), []); // +40% but only 4 days
    assert.deepEqual(found(years('inventory_days', [40, 80])), [['inventory-outpacing-sales', 'WATCH']]);
  });
  it('uses the published cut-offs for the M-Score and Z-Score', () => {
    assert.deepEqual(found(years('beneish_m', [-1.78])), []);
    assert.deepEqual(found(years('beneish_m', [-1.77])), [['beneish-above-cutoff', 'WATCH']]);
    assert.deepEqual(found(years('altman_z', [1.1])), []);
    assert.deepEqual(found(years('altman_z', [1.09])), [['altman-low', 'WATCH']]);
  });
  it('watches falling interest cover', () => {
    assert.deepEqual(found(years('interest_cover', [5, 3.4])), [['interest-cover', 'WATCH']]); // -32%, below 4
    assert.deepEqual(found(years('interest_cover', [20, 10])), []); // halved but comfortable
    assert.deepEqual(found(years('interest_cover', [3.5, 3.2])), []);
    assert.deepEqual(found(years('interest_cover', [1.2])), [['interest-cover', 'SERIOUS']]);
  });
  it('watches a rising or high pledge', () => {
    const q = (values: number[]) => values.map((v, i) => row('promoter_pledge', ['2024-12-31', '2025-03-31', '2025-06-30'][i], v, 'QUARTER'));
    assert.deepEqual(found(q([0, 2, 5])), [['promoter-pledge', 'WATCH']]);
    assert.deepEqual(found(q([3, 3, 4])), []);
    assert.deepEqual(found(q([60, 58, 55]), 'BANK'), [['promoter-pledge', 'SERIOUS']]);
  });
  it('watches rising bad loans, for lenders only', () => {
    assert.deepEqual(found(years('gross_npa', [2, 2.6]), 'BANK'), [['bad-loans-rising', 'WATCH']]);
    assert.deepEqual(found(years('gross_npa', [2, 4.5]), 'BANK'), [['bad-loans-rising', 'SERIOUS']]);
    assert.deepEqual(found(years('gross_npa', [10, 10.6]), 'BANK'), []); // +0.6 points but only 6%
    assert.deepEqual(found(years('gross_npa', [2, 4.5])), []);
  });
  it('ignores a reading that is years older than the newest data', () => {
    assert.deepEqual(found([row('beneish_m', '2021-03-31', 0), row('revenue', '2025-03-31', 1)]), []);
  });
  it('explains, gives the threshold and ordinary reasons, and neither accuses nor advises', () => {
    const all = [
      ...detectRedFlags([
        ...years('net_income', [100, 100, 100]), ...years('ocf', [-10, 5, 1]), ...years('receivable_days', [50, 90]), ...years('inventory_days', [50, 90]),
        ...years('beneish_m', [0]), ...years('altman_z', [0]), ...years('interest_cover', [5, 1]), ...years('promoter_pledge', [0, 60]),
      ], 'GENERAL'),
      ...detectRedFlags(years('gross_npa', [2, 5]), 'BANK'),
    ];
    assert.equal(all.length, 8);
    assert.equal(new Set(all.map((f) => f.id)).size, 8);
    for (const f of all) {
      assert.match(f.explanation, /Shown when .+ This can also happen for ordinary reasons: .+/);
      assert.doesNotMatch(`${f.title} ${f.explanation}`, /fraud|manipulat|cook|fake|avoid|\bbuy\b|should|—/i);
      assert.doesNotMatch(f.title, /\bsell\b/i);
      assert.doesNotMatch(f.explanation, /NaN|Infinity/);
    }
  });
});

describe('detectRestatements', () => {
  it('flags a figure changed by 1% or more between versions of one period', () => {
    const flags = detectRestatements([period('2025-03-31', { revenue: 100, netIncome: 10 }), period('2025-03-31', { revenue: 92, netIncome: 10.05 })]);
    assert.equal(flags.length, 1);
    assert.match(flags[0].explanation, /revenue by -8%/);
    assert.doesNotMatch(flags[0].explanation, /net profit/);
  });
  it('does not confuse standalone with consolidated, or one year with another', () => {
    assert.deepEqual(detectRestatements([period('2025-03-31', { revenue: 100 }), period('2025-03-31', { revenue: 50 }, { basis: 'STANDALONE' }), period('2024-03-31', { revenue: 70 })]), []);
  });
});
