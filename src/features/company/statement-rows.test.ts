import assert from 'node:assert/strict';
import test from 'node:test';
import { LINE_ITEMS } from '../../contracts/metrics.ts';
import type { StatementLineKey, StatementLines } from '../../contracts/services.ts';
import { lastTwelveMonths, rowValue } from './statement-rows.ts';

const line = (periodEnd: string, values: Partial<Record<StatementLineKey, number | null>>, over: Partial<StatementLines> = {}): StatementLines => ({
  periodType: 'QUARTER', periodEnd, fiscalLabel: periodEnd, currency: 'USD', derived: [], breaks: [], provenance: { source: 't', sourceUrl: null, asOf: periodEnd, licence: 'TEST' },
  values: { ...Object.fromEntries([...LINE_ITEMS, 'operatingExpenses'].map((k) => [k, null])), ...values } as StatementLines['values'], ...over,
});
const ENDS = ['2026-09-30', '2026-06-30', '2026-03-31', '2025-12-31', '2025-09-30', '2025-06-30', '2025-03-31', '2024-12-31'];
const quarters = ENDS.map((e, i) => line(e, { revenue: i < 4 ? 10 : 8, netIncome: i === 1 ? null : 2 }));

test('four quarters are added up only when they are newer than the last year', () => {
  const t = lastTwelveMonths(quarters, '2025-12-31', ['revenue', 'netIncome'])!;
  assert.deepEqual([t.periodEnd, t.sums.revenue, t.before?.revenue], ['2026-09-30', 40, 32]);
  assert.equal(t.sums.netIncome, null, 'a missing quarter is never filled in');
  assert.equal(lastTwelveMonths(quarters, '2026-09-30', ['revenue']), null);
  assert.equal(lastTwelveMonths(quarters, '2026-09-26', ['revenue']), null);
});
test('a missing quarter or a change of currency stops the sum', () => {
  assert.equal(lastTwelveMonths(quarters.filter((_, i) => i !== 2), '2025-12-31', ['revenue']), null);
  assert.equal(lastTwelveMonths(quarters.map((q, i) => (i === 3 ? { ...q, currency: 'INR' } : q)), '2025-12-31', ['revenue']), null);
  assert.equal(lastTwelveMonths(quarters.slice(0, 4), '2025-12-31', ['revenue'])!.before, null);
});
test('a line that changed meaning is not added across the change', () => {
  const at = (i: number) => lastTwelveMonths(quarters.map((q, k) => (k === i ? { ...q, breaks: ['revenue' as const] } : q)), '2025-12-31', ['revenue'])!;
  assert.equal(at(1).sums.revenue, null);
  assert.deepEqual([at(3).sums.revenue, at(3).before?.revenue], [40, null]);
});
test('free cash flow takes spending off, whichever sign it was reported with', () => {
  assert.equal(rowValue(line('2026-03-31', { operatingCashFlow: 10, capex: 3 }), 'freeCashFlow'), 7);
  assert.equal(rowValue(line('2026-03-31', { operatingCashFlow: 10, capex: -3 }), 'freeCashFlow'), 7);
  assert.equal(rowValue(line('2026-03-31', { operatingCashFlow: 10 }), 'freeCashFlow'), null);
});
