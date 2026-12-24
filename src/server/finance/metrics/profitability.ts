import { roce, roe, roic } from '../core/ratios.ts';
import { type FormulaGroup, percent } from './calc.ts';

export const profitability: FormulaGroup = {
  gross_margin: {
    version: 'margin@1', formula: 'gross profit / revenue', requires: ['grossProfit', 'revenue'],
    compute: (c) => percent(c.own('grossProfit'), c.positive(c.own('revenue'), 'revenue')),
  },
  operating_margin: {
    version: 'margin@1', formula: 'EBIT / revenue', requires: ['ebit', 'revenue'],
    compute: (c) => percent(c.own('ebit'), c.positive(c.own('revenue'), 'revenue')),
  },
  net_margin: {
    version: 'margin@1', formula: 'net profit / revenue', requires: ['netIncome', 'revenue'],
    compute: (c) => percent(c.own('netIncome'), c.positive(c.own('revenue'), 'revenue')),
  },
  roce: {
    version: 'roce-avg@1', formula: 'EBIT / average (total assets - current liabilities)', requires: ['ebit', 'totalAssets', 'currentLiabilities'],
    compute: (c) => {
      const p = { periodEnd: '', ebit: c.year('ebit'), totalAssets: c.average('totalAssets'), currentLiabilities: c.average('currentLiabilities') };
      c.positive(p.totalAssets - p.currentLiabilities, 'capital employed');
      return 100 * (roce(p) ?? NaN);
    },
  },
  roe: {
    version: 'roe-avg@1', formula: 'net profit / average shareholders’ equity', requires: ['netIncome', 'shareholdersEquity'],
    compute: (c) => {
      const now = { periodEnd: '', netIncome: c.year('netIncome'), shareholdersEquity: c.year('shareholdersEquity') };
      const prior = { periodEnd: '', shareholdersEquity: c.year('shareholdersEquity', 1) };
      // Both ends, not just their mean: a positive average of a negative and a positive year is not a base for a return.
      c.positive(now.shareholdersEquity, 'shareholdersEquity');
      c.positive(prior.shareholdersEquity, 'prior.shareholdersEquity');
      return 100 * (roe(now, prior) ?? NaN);
    },
  },
  roic: {
    version: 'roic-avg@1', formula: 'EBIT x (1 - tax / pre-tax profit) / average (total debt + equity - cash)',
    requires: ['ebit', 'taxExpense', 'pretaxIncome', 'totalDebt', 'shareholdersEquity', 'cashAndEquivalents'],
    compute: (c) => {
      const taxRate = c.year('taxExpense') / c.positive(c.year('pretaxIncome'), 'pretaxIncome');
      if (taxRate < 0 || taxRate >= 1) return c.fail('effective tax rate between 0% and 100%');
      const p = {
        periodEnd: '', ebit: c.year('ebit'), totalDebt: c.average('totalDebt'),
        shareholdersEquity: c.average('shareholdersEquity'), cashAndEquivalents: c.average('cashAndEquivalents'),
      };
      c.positive(p.totalDebt + p.shareholdersEquity - p.cashAndEquivalents, 'invested capital');
      return 100 * (roic(p, taxRate) ?? NaN);
    },
  },
  roa: {
    version: 'roa-avg@1', formula: 'net profit / average total assets', requires: ['netIncome', 'totalAssets'],
    compute: (c) => percent(c.year('netIncome'), c.positive(c.average('totalAssets'), 'totalAssets')),
  },
};
