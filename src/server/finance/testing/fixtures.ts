import { type EntityKind, LINE_ITEMS, type StatementItems } from '../../../contracts/metrics.ts';
import type { ComputedMetric, FinanceInput, FinancePeriod } from '../../../contracts/services.ts';

/** Made-up companies with round numbers, so every expected value can be checked by hand. Test use only. */
export const FY2024: StatementItems = {
  revenue: 1000, costOfRevenue: 600, sga: 100, depreciation: 50, ebit: 250, interestExpense: 50, pretaxIncome: 200, taxExpense: 50, netIncome: 150,
  operatingCashFlow: 160, capex: 60, receivables: 100, inventory: 120, currentAssets: 400, ppeNet: 500, totalAssets: 1000, currentLiabilities: 200,
  longTermDebt: 200, totalDebt: 250, totalLiabilities: 500, retainedEarnings: 300, shareholdersEquity: 500, cashAndEquivalents: 50, sharesOutstanding: 100,
};
export const FY2025: StatementItems = {
  revenue: 1200, costOfRevenue: 700, sga: 130, depreciation: 60, ebit: 310, interestExpense: 62, pretaxIncome: 248, taxExpense: 62, netIncome: 186,
  operatingCashFlow: 222, capex: 72, receivables: 140, inventory: 160, currentAssets: 480, ppeNet: 560, totalAssets: 1200, currentLiabilities: 240,
  longTermDebt: 220, totalDebt: 270, totalLiabilities: 580, retainedEarnings: 420, shareholdersEquity: 620, cashAndEquivalents: 70, sharesOutstanding: 100,
};
export const BANK_2024: StatementItems = {
  revenue: 900, netIncome: 100, interestIncome: 800, interestExpense: 480, netInterestIncome: 320, averageEarningAssets: 9000, grossAdvances: 7000, grossNpaAmount: 210,
  netNpaAmount: 70, netAdvances: 6860, provisions: 60, riskWeightedAssets: 6000, totalCapital: 960, deposits: 8000, casaDeposits: 3200, borrowings: 1000,
  totalAssets: 10000, totalLiabilities: 9100, shareholdersEquity: 900, sharesOutstanding: 100,
};
export const BANK_2025: StatementItems = {
  revenue: 1050, netIncome: 120, interestIncome: 950, interestExpense: 570, netInterestIncome: 380, averageEarningAssets: 10000, grossAdvances: 8000, grossNpaAmount: 200,
  netNpaAmount: 50, netAdvances: 7850, provisions: 75, riskWeightedAssets: 7000, totalCapital: 1190, deposits: 9000, casaDeposits: 3780, borrowings: 1000,
  totalAssets: 11500, totalLiabilities: 10500, shareholdersEquity: 1000, sharesOutstanding: 100,
};

export function period(periodEnd: string, items: StatementItems, over: Partial<FinancePeriod> = {}): FinancePeriod {
  const p = { basis: 'CONSOLIDATED', periodType: 'ANNUAL', periodEnd, currency: 'INR', items, ...over } as const;
  return { ...p, id: over.id ?? `${p.basis[0]}-${p.periodType[0]}-${periodEnd}` };
}
export const quarter = (periodEnd: string, items: StatementItems, over: Partial<FinancePeriod> = {}) => period(periodEnd, items, { periodType: 'QUARTER', ...over });

export function input(over: Partial<FinanceInput> = {}): FinanceInput {
  return { entityType: 'GENERAL', annual: [], quarterly: [], price: { close: 30, date: '2025-05-30' }, shareholding: [], ...over };
}

/** Six years: only 2024 and 2025 are full statements. */
export const GENERAL = input({
  annual: [
    period('2020-03-31', { revenue: 500, netIncome: 60 }), period('2021-03-31', { revenue: 550, netIncome: 70 }), period('2022-03-31', { revenue: 600, netIncome: 93 }),
    period('2023-03-31', { revenue: 800, netIncome: 120, totalAssets: 900 }), period('2024-03-31', FY2024), period('2025-03-31', FY2025),
  ],
  shareholding: [{ periodEnd: '2025-03-31', promoterPct: 51.2, promoterPledgedPct: 4 }],
});
export const lender = (entityType: EntityKind): FinanceInput =>
  input({ entityType, annual: [period('2024-03-31', BANK_2024), period('2025-03-31', BANK_2025)], shareholding: GENERAL.shareholding });

/** Every amount multiplied by k; share counts are not money. */
export function scaled(source: FinanceInput, k: number): FinanceInput {
  const grow = (p: FinancePeriod): FinancePeriod => ({
    ...p, items: Object.fromEntries(LINE_ITEMS.filter((i) => i in p.items).map((i) => { const v = p.items[i]; return [i, typeof v === 'number' && i !== 'sharesOutstanding' ? v * k : v]; })),
  });
  return { ...source, annual: source.annual.map(grow), quarterly: source.quarterly.map(grow), price: source.price && { ...source.price, close: source.price.close * k } };
}

export function find(rows: readonly ComputedMetric[], key: string, periodEnd = '2025-03-31', periodType: ComputedMetric['periodType'] = 'ANNUAL'): ComputedMetric {
  const row = rows.find((r) => r.key === key && r.periodEnd === periodEnd && r.periodType === periodType);
  if (!row) throw new Error(`no ${key} for ${periodType} ${periodEnd}`);
  return row;
}
