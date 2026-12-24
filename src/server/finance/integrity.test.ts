import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { StatementItems } from '../../contracts/metrics.ts';
import { checkIntegrity, checkPeriodSequence } from './integrity.ts';
import { BANK_2024, BANK_2025, FY2024, FY2025, period } from './testing/fixtures.ts';

const rules = (items: StatementItems) => checkIntegrity(items).map((i) => i.rule);

describe('checkIntegrity', () => {
  it('passes clean and empty statements', () => {
    for (const items of [FY2024, FY2025, BANK_2024, BANK_2025, {}]) assert.deepEqual(checkIntegrity(items), []);
  });
  it('checks assets = liabilities + equity + minority interest', () => {
    const base = { totalAssets: 1000, totalLiabilities: 600, shareholdersEquity: 350 };
    assert.deepEqual(rules({ ...base, minorityInterest: 50 }), []); // 600 + 350 + 50
    assert.deepEqual(rules(base), ['balance_sheet_identity']); // 950
    assert.deepEqual(rules({ ...base, shareholdersEquity: 400, minorityInterest: 50 }), []); // minority already inside equity
    assert.deepEqual(rules({ ...base, shareholdersEquity: 391 }), []); // 991, within 1%
    assert.deepEqual(rules({ ...base, shareholdersEquity: 389 }), ['balance_sheet_identity']); // 989
  });
  it('checks gross profit and net interest income', () => {
    assert.deepEqual(rules({ revenue: 100, costOfRevenue: 60, grossProfit: 45 }), ['gross_profit_identity']);
    assert.deepEqual(rules({ interestIncome: 100, interestExpense: 60, netInterestIncome: 40.5 }), []);
    assert.deepEqual(rules({ interestIncome: 100, interestExpense: 60, netInterestIncome: 30 }), ['net_interest_income_identity']);
  });
  it('checks that a part is not larger than its whole', () => {
    assert.deepEqual(rules({ grossNpaAmount: 100, netNpaAmount: 120 }), ['net_npa_within_gross_npa']);
    assert.deepEqual(rules({ deposits: 100, casaDeposits: 130 }), ['casa_within_deposits']);
  });
  it('checks impossible signs and values', () => {
    assert.deepEqual(rules({ receivables: -1 }), ['impossible_sign']);
    assert.deepEqual(rules({ sharesOutstanding: 0 }), ['impossible_value']);
    assert.deepEqual(rules({ revenue: NaN }), ['not_a_number']);
    assert.deepEqual(rules({ netIncome: -10, shareholdersEquity: -20, retainedEarnings: -30, operatingCashFlow: -5 }), []);
  });
});

describe('checkPeriodSequence', () => {
  const times = (k: number): StatementItems => Object.fromEntries(Object.entries(FY2025).map(([key, v]) => [key, key === 'sharesOutstanding' ? v : (v as number) * k]));
  const check = (items: StatementItems, end = '2025-03-31', over = {}) => checkPeriodSequence([period('2024-03-31', FY2024), period(end, items, over)]).map((i) => i.rule);
  it('finds lakh, crore and rupee mix-ups in both directions', () => {
    for (const k of [100, 1e5, 1e7, 1e-2, 1e-5, 1e-7]) assert.deepEqual(check(times(k)), ['unit_scale_jump'], `x${k}`);
  });
  it('leaves real change alone: 5x growth, or one item moving 100x', () => {
    assert.deepEqual(check(times(5)), []);
    assert.deepEqual(check({ ...FY2025, capex: 6000 }), []);
  });
  it('finds a changed fiscal year and currency', () => {
    assert.deepEqual(checkPeriodSequence([period('2023-03-31', FY2024), period('2023-12-31', FY2025)]).map((i) => i.rule), ['fiscal_year_change']);
    assert.deepEqual(check(FY2025, '2025-03-31', { currency: 'USD' }), ['currency_change']);
  });
});
