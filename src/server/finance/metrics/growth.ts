import type { LineItem } from '../../../contracts/metrics.ts';
import { cagr } from '../core/returns.ts';
import { type Calc, type FormulaGroup, percent } from './calc.ts';

function yearOnYear(c: Calc, item: LineItem): number {
  const now = c.ownForGrowth(item);
  const before = c.positive(c.ownYearAgo(item), `prior.${item}`);
  return percent(now - before, before);
}

/** Growth from zero or a loss has no meaning, so it is refused rather than given a sign that misleads. */
function yearlyGrowth(c: Calc, item: LineItem, years: number): number {
  const end = c.year(item);
  const start = c.positive(c.year(item, years), `${years}y-ago.${item}`);
  if (end < 0) return c.fail(`${item} not negative`);
  return 100 * (cagr(start, end, years) ?? NaN);
}

export const growth: FormulaGroup = {
  revenue: { version: 'revenue@1', formula: 'Reported revenue for the period', requires: ['revenue'], compute: (c) => c.own('revenue') },
  net_income: { version: 'net-income@1', formula: 'Reported net profit for the period', requires: ['netIncome'], compute: (c) => c.own('netIncome') },
  revenue_growth_yoy: { version: 'yoy@1', formula: '(revenue - same period last year) / same period last year', requires: ['revenue'], compute: (c) => yearOnYear(c, 'revenue') },
  profit_growth_yoy: { version: 'yoy@1', formula: '(net profit - same period last year) / same period last year', requires: ['netIncome'], compute: (c) => yearOnYear(c, 'netIncome') },
  revenue_cagr_3y: { version: 'cagr@1', formula: '(revenue / revenue 3 years ago)^(1/3) - 1', requires: ['revenue'], compute: (c) => yearlyGrowth(c, 'revenue', 3) },
  revenue_cagr_5y: { version: 'cagr@1', formula: '(revenue / revenue 5 years ago)^(1/5) - 1', requires: ['revenue'], compute: (c) => yearlyGrowth(c, 'revenue', 5) },
  profit_cagr_3y: { version: 'cagr@1', formula: '(net profit / net profit 3 years ago)^(1/3) - 1', requires: ['netIncome'], compute: (c) => yearlyGrowth(c, 'netIncome', 3) },
};
