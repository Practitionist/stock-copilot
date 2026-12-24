import assert from 'node:assert/strict';
import test from 'node:test';
import { LINE_ITEMS } from '../../contracts/metrics.ts';
import type { StatementLineKey, StatementLines } from '../../contracts/services.ts';
import { gapNotes, GENERAL_STATEMENTS, lastTwelveMonths, LENDER_STATEMENTS, rowsFor, rowValue } from './statement-rows.ts';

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

const row = (l: StatementLines, statement: (typeof GENERAL_STATEMENTS)[number]) => Object.fromEntries(rowsFor(statement, [l]).map((r) => [r.label, rowValue(l, r.key)]));
test('the profit and loss adds up from its own rows', () => {
  // Infosys, year to March 2025, in $ million.
  const infosys = line('2025-03-31', { ebit: 4071, interestExpense: 49, pretaxIncome: 4447, taxExpense: 1285, netIncome: 3158, minorityInterest: 50 });
  const shown = row(infosys, GENERAL_STATEMENTS[0]);
  assert.equal(shown['Other income, after other costs'], 425);
  assert.equal(shown['Profit of other owners'], 4);
  // HDFC Bank, year to March 2025, in crore.
  const bank = row(line('2025-03-31', { netInterestIncome: 140_449, revenue: 219_013, provisions: 18_138, pretaxIncome: 86_155, taxExpense: 17_501, netIncome: 67_351, minorityInterest: 94_600 }), LENDER_STATEMENTS[0]);
  assert.deepEqual([bank['Fees and other income'], bank['Running and other costs'], bank['Profit of other owners']], [78_564, 114_720, 1303]);
});
test('a row we cannot work out exactly, or that is nothing, is not shown', () => {
  assert.ok(!('Other income, after other costs' in row(line('2025-03-31', { ebit: 5, netIncome: 3 }), GENERAL_STATEMENTS[0])));
  const clean = line('2025-03-31', { ebit: 5, interestExpense: 0, pretaxIncome: 5, taxExpense: 1, netIncome: 4 });
  assert.ok(!Object.keys(row(clean, GENERAL_STATEMENTS[0])).some((k) => /Other income|other owners|after tax/.test(k)));
  assert.ok('Other items after tax' in row(line('2025-03-31', { pretaxIncome: 10, taxExpense: 2, netIncome: 7 }), GENERAL_STATEMENTS[0]));
});
test('missing interest is said to be inside other income', () => {
  const apple = line('2026-09-26', { ebit: 158_063, pretaxIncome: 159_237 });
  assert.equal(rowValue(apple, 'otherIncome'), 1174);
  assert.equal(gapNotes(GENERAL_STATEMENTS[0], [apple]).length, 1);
  assert.equal(gapNotes(GENERAL_STATEMENTS[1], [apple]).length, 0);
});
