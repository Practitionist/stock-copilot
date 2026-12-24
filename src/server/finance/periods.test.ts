import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { StatementItems } from '../../contracts/metrics.ts';
import { computeMetrics } from './compute.ts';
import { shiftMonths, toDate, toTime } from './periods.ts';
import { find, FY2024, FY2025, input, period, quarter } from './testing/fixtures.ts';

const ends = ['2023-06-30', '2023-09-30', '2023-12-31', '2024-03-31', '2024-06-30', '2024-09-30', '2024-12-31', '2025-03-31'];
const quarters = (make: (i: number) => StatementItems) => ends.map((d, i) => quarter(d, make(i)));

describe('calendar', () => {
  it('stays inside the target month', () => {
    assert.equal(toDate(shiftMonths(toTime('2025-05-31'), -3)), '2025-02-28');
    assert.equal(toDate(shiftMonths(toTime('2024-02-29'), -12)), '2023-02-28');
    assert.equal(toDate(shiftMonths(toTime('2025-03-31'), -6)), '2024-09-30');
  });
});

describe('quarters', () => {
  it('compares with the same quarter last year, not the quarter before', () => {
    const rows = computeMetrics(input({ quarterly: quarters((i) => ({ revenue: [10, 20, 30, 40, 11, 24, 33, 50][i] })) }));
    assert.equal(find(rows, 'revenue_growth_yoy', '2025-03-31', 'QUARTER').value, 25); // 50 vs 40
    assert.equal(find(rows, 'revenue_growth_yoy', '2024-09-30', 'QUARTER').value, 20); // 24 vs 20
    assert.deepEqual(find(rows, 'revenue_growth_yoy', '2024-03-31', 'QUARTER').missing, ['quarterly statement ending 2023-03-31']);
  });
  it('uses the trailing twelve months for returns and multiples, and the quarter itself for margins', () => {
    const rows = computeMetrics(input({ quarterly: quarters((i) => ({ revenue: 100, netIncome: i + 1, shareholdersEquity: 100 + 10 * i, sharesOutstanding: 10 })) }));
    // Net profit 5 + 6 + 7 + 8 = 26; equity mean(170, 130) = 150
    assert.equal(find(rows, 'roe', '2025-03-31', 'QUARTER').value, 17.3333333333);
    assert.equal(find(rows, 'pe', '2025-03-31', 'QUARTER').value, 11.5384615385); // 30 x 10 / 26
    assert.equal(find(rows, 'net_margin', '2025-03-31', 'QUARTER').value, 8); // 8 / 100
    assert.equal(find(rows, 'roe', '2025-03-31', 'QUARTER').inputs.statementIds.length, 5);
  });
  it('averages, not sums, average earning assets over the four quarters', () => {
    const rows = computeMetrics(input({ entityType: 'BANK', quarterly: quarters(() => ({ netInterestIncome: 10, averageEarningAssets: 1000 })) }));
    assert.equal(find(rows, 'nim', '2025-03-31', 'QUARTER').value, 4); // 40 / 1000
  });
  it('refuses a trailing year with a missing quarter', () => {
    const quarterly = quarters(() => ({ operatingCashFlow: 10, netIncome: 8 })).filter((q) => q.periodEnd !== '2024-12-31');
    assert.deepEqual(find(computeMetrics(input({ quarterly })), 'ocf_to_net_income', '2025-03-31', 'QUARTER').missing, ['quarterly statement ending 2024-12-31']);
  });
  it('sums quarters without binary rounding noise', () => {
    const rows = computeMetrics(input({ quarterly: quarters(() => ({ operatingCashFlow: 0.1, netIncome: 0.1 })) }));
    assert.equal(find(rows, 'ocf_to_net_income', '2025-03-31', 'QUARTER').value, 1);
  });
});

describe('gaps and fiscal-year changes', () => {
  it('does not compare across a missing year', () => {
    const rows = computeMetrics(input({ annual: [period('2023-03-31', FY2024), period('2025-03-31', FY2025)] }));
    assert.deepEqual(find(rows, 'revenue_growth_yoy').missing, ['annual statement ending 2024-03-31']);
    assert.equal(find(rows, 'net_margin').status, 'OK');
  });
  it('rejects a 15-month year as a base and as a result, then recovers', () => {
    const rows = computeMetrics(input({ annual: ['2022-12-31', '2024-03-31', '2025-03-31', '2026-03-31'].map((d) => period(d, FY2025)) }));
    const odd = '12-month year ending 2024-03-31 (fiscal year changed)';
    assert.ok(find(rows, 'revenue_growth_yoy', '2024-03-31').missing.includes(odd));
    assert.deepEqual(find(rows, 'revenue_growth_yoy', '2025-03-31').missing, [odd]);
    assert.equal(find(rows, 'revenue_growth_yoy', '2026-03-31').value, 0);
    assert.equal(find(rows, 'revenue', '2024-03-31').status, 'OK');
  });
  it('accepts 52/53-week years', () => {
    const rows = computeMetrics(input({ annual: [period('2023-09-30', FY2024), period('2024-09-28', FY2025)] }));
    assert.equal(find(rows, 'revenue_growth_yoy', '2024-09-28').value, 20);
  });
});

describe('basis, currency and units', () => {
  it('prefers consolidated and never compares it with standalone', () => {
    const annual = [period('2024-03-31', FY2024, { basis: 'STANDALONE' }), period('2025-03-31', FY2025), period('2025-03-31', FY2024, { basis: 'STANDALONE' })];
    const rows = computeMetrics(input({ annual }));
    assert.equal(find(rows, 'revenue').value, 1200);
    assert.deepEqual(find(rows, 'revenue_growth_yoy').missing, ['annual statement ending 2024-03-31']);
    assert.ok(rows.every((r) => r.inputs.statementIds.every((id) => id.startsWith('C-'))));
  });
  it('uses standalone when that is all there is, or when consolidated has stopped', () => {
    const alone = (d: string, items: StatementItems) => period(d, items, { basis: 'STANDALONE' });
    const annual = [alone('2024-03-31', FY2024), alone('2025-03-31', FY2025)];
    assert.equal(find(computeMetrics(input({ annual })), 'revenue_growth_yoy').value, 20);
    assert.equal(find(computeMetrics(input({ annual: [...annual, period('2022-03-31', FY2024)] })), 'revenue_growth_yoy').value, 20);
  });
  it('refuses growth across a lakh/crore mix-up or a currency change', () => {
    const inCrore = Object.fromEntries(Object.entries(FY2025).map(([k, v]) => [k, k === 'sharesOutstanding' ? v : (v as number) / 100]));
    const reason = ['same currency and unit scale as 2024-03-31'];
    assert.deepEqual(find(computeMetrics(input({ annual: [period('2024-03-31', FY2024), period('2025-03-31', inCrore)] })), 'revenue_growth_yoy').missing, reason);
    assert.deepEqual(find(computeMetrics(input({ annual: [period('2024-03-31', FY2024, { currency: 'USD' }), period('2025-03-31', FY2025)] })), 'revenue_growth_yoy').missing, reason);
  });
  it('takes the last supplied version of a restated period', () => {
    const annual = [period('2025-03-31', { revenue: 100 }, { id: 'v1' }), period('2025-03-31', { revenue: 90 }, { id: 'v2' })];
    const row = find(computeMetrics(input({ annual })), 'revenue');
    assert.deepEqual([row.value, row.inputs.statementIds], [90, ['v2']]);
  });
});

describe('shareholding', () => {
  it('adds a quarterly row for filing dates without a statement, once per date', () => {
    const s = (periodEnd: string, promoterPct: number | null) => ({ periodEnd, promoterPct, promoterPledgedPct: null });
    const rows = computeMetrics(input({ quarterly: [quarter('2025-03-31', {})], shareholding: [s('2025-06-30', 50), s('2025-03-31', 51)] })).filter((r) => r.key === 'promoter_holding');
    assert.deepEqual(rows.map((r) => [r.periodEnd, r.value]), [['2025-03-31', 51], ['2025-06-30', 50]]);
  });
});
