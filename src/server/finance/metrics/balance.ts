import { debtToEquity } from '../core/ratios.ts';
import type { FormulaGroup } from './calc.ts';

export const balance: FormulaGroup = {
  debt_to_equity: {
    version: 'debt-equity@1', formula: 'total debt / shareholders’ equity', requires: ['totalDebt', 'shareholdersEquity'],
    compute: (c) => {
      const p = c.statement(['totalDebt', 'shareholdersEquity']);
      c.positive(p.shareholdersEquity ?? NaN, 'shareholdersEquity');
      return debtToEquity(p) ?? NaN;
    },
  },
  interest_cover: {
    version: 'interest-cover@1', formula: 'EBIT / interest expense', requires: ['ebit', 'interestExpense'],
    compute: (c) => c.year('ebit') / c.positive(c.year('interestExpense'), 'interestExpense'),
  },
  current_ratio: {
    version: 'current-ratio@1', formula: 'current assets / current liabilities', requires: ['currentAssets', 'currentLiabilities'],
    compute: (c) => c.own('currentAssets') / c.positive(c.own('currentLiabilities'), 'currentLiabilities'),
  },
};
