import type { LineItem } from '../../../contracts/metrics.ts';
import { type Calc, type FormulaGroup, percent } from './calc.ts';

const share = (c: Calc, part: LineItem, whole: LineItem): number => percent(c.own(part), c.positive(c.own(whole), whole));

/** Many NBFCs may not take deposits. Theirs count only if reported at both ends; a bank must always report them. */
function averageFunds(c: Calc): number {
  const depositsNow = c.peek('deposits');
  const depositsBefore = c.peek('deposits', 1);
  const noDeposits = c.entityType === 'NBFC' && depositsNow === null && depositsBefore === null;
  return c.average('borrowings') + (noDeposits ? 0 : c.average('deposits'));
}

export const lender: FormulaGroup = {
  nim: {
    version: 'nim@1', formula: '12-month net interest income / average earning assets', requires: ['netInterestIncome', 'averageEarningAssets'],
    compute: (c) => percent(c.year('netInterestIncome'), c.positive(c.year('averageEarningAssets'), 'averageEarningAssets')),
  },
  gross_npa: { version: 'npa@1', formula: 'gross bad loans / gross loans', requires: ['grossNpaAmount', 'grossAdvances'], compute: (c) => share(c, 'grossNpaAmount', 'grossAdvances') },
  net_npa: { version: 'npa@1', formula: 'net bad loans / net loans', requires: ['netNpaAmount', 'netAdvances'], compute: (c) => share(c, 'netNpaAmount', 'netAdvances') },
  provision_coverage: {
    version: 'pcr@1', formula: '(gross bad loans - net bad loans) / gross bad loans', requires: ['grossNpaAmount', 'netNpaAmount'],
    compute: (c) => {
      const gross = c.positive(c.own('grossNpaAmount'), 'grossNpaAmount');
      return percent(gross - c.own('netNpaAmount'), gross);
    },
  },
  capital_adequacy: { version: 'crar@1', formula: 'total regulatory capital / risk-weighted assets', requires: ['totalCapital', 'riskWeightedAssets'], compute: (c) => share(c, 'totalCapital', 'riskWeightedAssets') },
  casa: { version: 'casa@1', formula: 'current and savings deposits / total deposits', requires: ['casaDeposits', 'deposits'], compute: (c) => share(c, 'casaDeposits', 'deposits') },
  cost_of_funds: {
    version: 'cost-of-funds@1', formula: '12-month interest expense / average (deposits + borrowings)', requires: ['interestExpense', 'deposits', 'borrowings'],
    compute: (c) => percent(c.year('interestExpense'), c.positive(averageFunds(c), 'deposits and borrowings')),
  },
  credit_cost: {
    version: 'credit-cost@1', formula: '12-month provisions charged / average gross loans', requires: ['provisions', 'grossAdvances'],
    compute: (c) => percent(c.year('provisions'), c.positive(c.average('grossAdvances'), 'grossAdvances')),
  },
};
