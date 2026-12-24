import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { basisNamed, datesIn, isPartYear, periodEnd, statementNamed, unitIn } from './headings.ts';

describe('dates over a column', () => {
  for (const [text, end] of [
    ['As at March 31, 2026', '2026-03-31'], ['As at 31st March, 2026', '2026-03-31'], ['31.03.2026', '2026-03-31'], ['31-Mar-26', '2026-03-31'], ['Year ended 31 March 2025 (Restated)', '2025-03-31'], ['As at April 1, 2024', '2024-03-31'], ['As at 1st April 2024', '2024-03-31'],
    ['December 31, 2025', '2025-12-31'], ['31 March2026', '2026-03-31'],
  ] as const) it(text, () => assert.deepEqual(datesIn(text), [end]));
  it('uses the heading of the table for a bare year', () => {
    assert.equal(periodEnd('2026', 'Balance sheet as at 31st March'), '2026-03-31');
    assert.equal(periodEnd('2025', 'for the year ended December 31,'), '2025-12-31');
    assert.equal(periodEnd('2025-26', ''), '2026-03-31');
    assert.equal(periodEnd('FY 26', ''), '2026-03-31');
    assert.equal(periodEnd('2026', 'Balance sheet'), null, 'a day nobody printed is not made up');
    assert.equal(periodEnd('2025-27', ''), null);
    assert.equal(periodEnd('Note', 'as at 31 March 2026'), null);
  });
});
describe('units', () => {
  for (const [text, factor] of [
    ['(₹ in crore, except share and per share data, unless otherwise stated)', 1e7], ['(All amounts in ₹ lakhs, unless otherwise stated)', 1e5], ['` in Lacs', 1e5], ['Rs. in million', 1e6], ["(₹ in '000)", 1e3], ['(₹ crore)', 1e7], ['in ₹ crores', 1e7], ['(Rupees in thousands)', 1e3],
    ['(Amount in ₹)', 1], ['Amounts in crore of rupees', 1e7], ['(₹ in Cr.)', 1e7], ['INR million', 1e6],
  ] as const) it(text, () => assert.equal(unitIn(text)?.factor, factor));
  it('knows dollars, and does not choose between two units', () => { assert.deepEqual([unitIn('(US$ in millions)')?.currency, unitIn('₹ in crore, US$ in million')], ['USD', null]); });
  for (const text of ['We sold 2 crore units', 'Growth in crossroads', 'Particulars', '10 lakh shares of ₹ 5 each']) it(`no unit in "${text}"`, () => assert.equal(unitIn(text), null));
});
describe('titles', () => {
  for (const [text, kind, basis] of [
    ['Consolidated Balance Sheet as at March 31, 2026', 'balance', 'CONSOLIDATED'], ['STANDALONE STATEMENT OF PROFIT AND LOSS', 'income', 'STANDALONE'], ['Profit & Loss Account for the year ended 31 March 2026', 'income', null], ['Consolidated Statement of Cash Flows (contd.)', 'cash', 'CONSOLIDATED'], ['Cash Flow Statement', 'cash', null], ['Example Industries Limited Balance Sheet', 'balance', null],
  ] as const) it(text, () => assert.deepEqual([statementNamed(text), basisNamed(text)], [kind, basis]));
  for (const text of ['Notes to the Balance Sheet', 'Statement of changes in equity', 'In our opinion the balance sheet gives a true and fair view of the state of affairs', 'The balance sheet and the statement of profit and loss dealt with by this report', 'Off-balance sheet items carried risk weights that management reviewed twice'])
    it(`not a title: ${text}`, () => assert.equal(statementNamed(text), null));
  it('knows part years', () => assert.deepEqual([isPartYear('Quarter ended 31 March 2026'), isPartYear('Year ended 31 March 2026')], [true, false]));
});
