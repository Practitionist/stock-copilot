import { ALTMAN_FORMULA_VERSION, altmanZ } from '../core/altman.ts';
import { BENEISH_FORMULA_VERSION, beneishMScore } from '../core/beneish.ts';
import { PIOTROSKI_FORMULA_VERSION, piotroskiFScore } from '../core/piotroski.ts';
import type { AnalyticsResult } from '../core/result.ts';
import { type Calc, type FormulaGroup, percent } from './calc.ts';

const BENEISH_ITEMS = ['revenue', 'grossProfit', 'receivables', 'currentAssets', 'ppeNet', 'totalAssets', 'depreciation', 'sga', 'currentLiabilities', 'longTermDebt'] as const;
const PIOTROSKI_ITEMS = ['netIncome', 'operatingCashFlow', 'totalAssets', 'longTermDebt', 'currentAssets', 'currentLiabilities', 'sharesOutstanding', 'revenue', 'grossProfit'] as const;
const ALTMAN_ITEMS = ['currentAssets', 'currentLiabilities', 'retainedEarnings', 'ebit', 'totalAssets', 'totalLiabilities', 'shareholdersEquity'] as const;

/** Gaps are already recorded by the reads, so core is only asked once the inputs are complete; what is left are zero denominators. */
function score<T>(c: Calc, run: () => AnalyticsResult<T>, pick: (value: T) => number): number {
  if (c.missing.size) return NaN;
  const r = run();
  if (r.status === 'ok') return pick(r.value);
  for (const m of r.missing) c.fail(m.replace(/^current\./, ''));
  return NaN;
}

export const forensic: FormulaGroup = {
  beneish_m: {
    version: BENEISH_FORMULA_VERSION, formula: '-4.84 + 0.920 DSRI + 0.528 GMI + 0.404 AQI + 0.892 SGI + 0.115 DEPI - 0.172 SGAI + 4.679 TATA - 0.327 LVGI',
    requires: [...BENEISH_ITEMS, 'netIncome', 'operatingCashFlow'],
    compute: (c) => {
      const now = c.statement([...BENEISH_ITEMS, 'netIncome', 'operatingCashFlow']);
      const prior = c.statement(BENEISH_ITEMS, 1);
      // The 1999 asset-quality index has no securities term. Core's extended one is used only if both years report it.
      if (c.peek('securities') !== null && c.peek('securities', 1) !== null) {
        now.securities = c.year('securities');
        prior.securities = c.year('securities', 1);
      }
      return score(c, () => beneishMScore(now, prior), (v) => v.mScore);
    },
  },
  piotroski_f: {
    version: PIOTROSKI_FORMULA_VERSION, formula: 'one point for each of nine checks passed', requires: PIOTROSKI_ITEMS,
    compute: (c) => {
      const current = c.statement(PIOTROSKI_ITEMS);
      const prior = c.statement(PIOTROSKI_ITEMS, 1);
      const hasThirdYear = c.peek('totalAssets', 2) !== null;
      if (!hasThirdYear) c.notes.push('year-end assets');
      const priorPrior = hasThirdYear ? { totalAssets: c.year('totalAssets', 2) } : undefined;
      return score(c, () => piotroskiFScore({ current, prior, priorPrior }), (v) => v.score);
    },
  },
  altman_z: {
    // Z'' rather than the 1968 Z: it suits service companies too and needs no share price, so past years are comparable.
    version: `${ALTMAN_FORMULA_VERSION}:z-double-prime`, formula: '6.56 X1 + 3.26 X2 + 6.72 X3 + 1.05 X4', requires: ALTMAN_ITEMS,
    compute: (c) => {
      const p = c.statement(ALTMAN_ITEMS);
      return score(c, () => altmanZ(p, { variant: 'z-double-prime' }), (v) => v.score);
    },
  },
  accruals_ratio: {
    version: 'accruals-avg@1', formula: '(net profit - cash from operations) / average total assets', requires: ['netIncome', 'operatingCashFlow', 'totalAssets'],
    compute: (c) => percent(c.year('netIncome') - c.year('operatingCashFlow'), c.positive(c.average('totalAssets'), 'totalAssets')),
  },
};
