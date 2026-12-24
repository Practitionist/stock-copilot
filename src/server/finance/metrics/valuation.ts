import { fcfYield, priceToEarnings } from '../core/ratios.ts';
import { impliedFcfGrowth, REVERSE_DCF_FORMULA_VERSION } from '../core/reverse-dcf.ts';
import { REVERSE_DCF_ASSUMPTIONS } from '../valuation/assumptions.ts';
import type { FormulaGroup } from './calc.ts';

export const valuation: FormulaGroup = {
  market_cap: { version: 'market-cap@1', formula: 'latest close x shares outstanding', requires: ['sharesOutstanding'], compute: (c) => c.marketCap() },
  pe: {
    version: 'pe@1', formula: 'market value / 12-month net profit', requires: ['sharesOutstanding', 'netIncome'],
    compute: (c) => priceToEarnings(c.marketCap(), c.positive(c.year('netIncome'), 'netIncome')) ?? NaN,
  },
  pb: {
    version: 'pb@1', formula: 'market value / shareholders’ equity', requires: ['sharesOutstanding', 'shareholdersEquity'],
    compute: (c) => c.marketCap() / c.positive(c.year('shareholdersEquity'), 'shareholdersEquity'),
  },
  fcf_yield: {
    version: 'fcf-yield@1', formula: '12-month free cash flow / market value', requires: ['sharesOutstanding', 'operatingCashFlow', 'capex'],
    compute: (c) => 100 * (fcfYield(c.statement(['operatingCashFlow', 'capex']), c.marketCap()) ?? NaN),
  },
  implied_fcf_growth: {
    version: REVERSE_DCF_FORMULA_VERSION, formula: 'growth g for which the present value of 10 years of free cash flow plus a terminal value equals market value',
    requires: ['sharesOutstanding', 'operatingCashFlow', 'capex'],
    compute: (c) => {
      const a = REVERSE_DCF_ASSUMPTIONS[c.currency];
      if (!a) return c.fail(`discount rate for ${c.currency}`);
      c.notes.push(`r=${a.discountRatePct}%,g=${a.terminalGrowthPct}%,${a.years}y`);
      const baseFcf = c.positive(c.year('operatingCashFlow') - Math.abs(c.year('capex')), 'free cash flow');
      const marketCap = c.marketCap();
      if (c.missing.size) return NaN;
      const r = impliedFcfGrowth({ marketCap, baseFcf, discountRate: a.discountRatePct / 100, terminalGrowth: a.terminalGrowthPct / 100, years: a.years });
      return r.status === 'ok' ? 100 * r.value.impliedGrowth : c.fail(r.missing.join(', '));
    },
  },
};
