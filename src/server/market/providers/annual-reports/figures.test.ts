import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { checkIntegrity } from '../../../finance/integrity.ts';
import { ANNUAL_REPORTS, reportPage, reportYears } from './figures.ts';

/** The row that counts for a year: the newest report that gives it. */
const year = (id: string, y: number) => reportYears(id).filter((r) => r.periodEnd.startsWith(String(y))).at(-1)!;
/** In the unit the report prints. */
const read = (id: string, y: number, ...items: string[]) => { const unit = ANNUAL_REPORTS.companies.find((c) => c.id === id)!.unit; return items.map((i) => (i === 'eps' ? year(id, y).items.eps : year(id, y).items[i as 'revenue']! / unit)); };

describe('accounts from the companies’ own annual reports', () => {
  it('are the printed ones, read from the pages by hand', () => {
    assert.deepEqual(read('NSE:WIPRO', 2026, 'revenue', 'pretaxIncome', 'taxExpense', 'netIncome', 'eps', 'totalAssets', 'shareholdersEquity', 'operatingCashFlow', 'capex'), [926_240, 173_422, 40_767, 131_974, 12.6, 1_414_077, 880_183, 149_316, 15_603]);
    assert.deepEqual(read('NSE:HDFCBANK', 2026, 'interestIncome', 'interestExpense', 'netIncome', 'eps', 'deposits', 'borrowings', 'totalAssets', 'operatingCashFlow'), [348_615.15, 185_491.23, 76_025.97, 49.5, 3_099_638.29, 588_484.55, 4_908_040.84, 113_506.38]);
  });
  it('add up what is printed in parts', () => {
    // Revenue less all costs but the finance costs; both kinds of loans; and for the bank, income after interest and provisions before tax.
    assert.deepEqual(read('NSE:WIPRO', 2026, 'ebit', 'totalDebt', 'receivables'), [926_240 - 791_812 + 14_577, 1_962 + 165_912, 349 + 135_901]);
    assert.deepEqual(read('NSE:HDFCBANK', 2026, 'netInterestIncome', 'revenue', 'taxExpense', 'provisions', 'pretaxIncome'), [163_123.92, 309_971.58, 22_921.99, 26_656.22, 102_141.45]);
  });
  it('balance, in every year of every report', () => {
    for (const { id } of ANNUAL_REPORTS.companies) for (const r of reportYears(id)) {
      const v = r.items as Record<string, number>;
      assert.deepEqual(checkIntegrity(r.items), [], `${id} ${r.periodEnd}`);
      assert.ok(Math.abs(v.totalLiabilities + v.shareholdersEquity + v.minorityInterest - v.totalAssets) < 1.1e7, `${id} ${r.doc} ${r.periodEnd}`);
      // What other owners get is what is left after tax.
      assert.ok(v.pretaxIncome - v.taxExpense - v.netIncome >= 0, `${id} ${r.doc} ${r.periodEnd}`);
    }
  });
  it('run from March 2021 to March 2026, each year with the same lines', () => {
    for (const { id } of ANNUAL_REPORTS.companies) {
      const lines = [2021, 2022, 2023, 2024, 2025, 2026].map((y) => Object.keys(year(id, y).items).filter((k) => k !== 'eps').sort().join());
      assert.equal(new Set(lines).size, 1, id);
    }
  });
  it('give earnings per share only where the last bonus issue is counted', () => {
    // 20.89 before the bonus of December 2024 and 10.44 after it are the same profit. HDFC Bank’s bonus was in August 2025.
    assert.deepEqual([2021, 2022, 2023, 2024, 2025, 2026].map((y) => year('NSE:WIPRO', y).items.eps), [undefined, undefined, undefined, 10.44, 12.56, 12.6]);
    assert.deepEqual([2024, 2025, 2026].map((y) => year('NSE:HDFCBANK', y).items.eps), [undefined, 46.41, 49.5]);
  });
  it('name the report and the page of each figure', () => {
    const wipro = year('NSE:WIPRO', 2026);
    assert.equal(wipro.source, 'Annual report 2025-26, Wipro, page 282');
    assert.deepEqual(reportPage('NSE:WIPRO', wipro.sourceUrl, ['operatingCashFlow', 'netIncome']), { source: 'Annual report 2025-26, Wipro, page 290', sourceUrl: `${wipro.sourceUrl.split('#')[0]}#page=290` });
    assert.deepEqual([reportPage('NSE:WIPRO', 'https://www.sec.gov/x', ['revenue']), reportPage('NSE:INFY', wipro.sourceUrl, ['revenue']), reportPage('NSE:WIPRO', wipro.sourceUrl, ['sga'])], [null, null, null]);
  });
});
