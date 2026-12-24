import type { StatementPeriod } from './statements.ts';
import { isFiniteNumber, safeDivide } from './result.ts';

/**
 * Standard accounting ratios. All return a plain fraction (0.234 = 23.4%) or a
 * multiple (x), or `null` when an input is missing or the denominator is zero
 * or not meaningful (for example negative equity). Banks and NBFCs need
 * sector-specific ratios; callers must not apply these blindly to financials.
 */
export const RATIOS_FORMULA_VERSION = 'ratios@1';

/** Return on capital employed: EBIT / (total assets - current liabilities). */
export function roce(p: StatementPeriod): number | null {
  if (!isFiniteNumber(p.totalAssets) || !isFiniteNumber(p.currentLiabilities)) {
    return null;
  }
  const capitalEmployed = p.totalAssets - p.currentLiabilities;
  return capitalEmployed > 0 ? safeDivide(p.ebit, capitalEmployed) : null;
}

/** Return on equity: net income / shareholders' equity (average when prior is given). */
export function roe(p: StatementPeriod, prior?: StatementPeriod): number | null {
  if (!isFiniteNumber(p.shareholdersEquity)) return null;
  const equity =
    prior && isFiniteNumber(prior.shareholdersEquity)
      ? (p.shareholdersEquity + prior.shareholdersEquity) / 2
      : p.shareholdersEquity;
  return equity > 0 ? safeDivide(p.netIncome, equity) : null;
}

/**
 * Return on invested capital: EBIT x (1 - tax rate) / (total debt + equity - cash).
 * The tax rate is an explicit input (effective or statutory), never assumed.
 */
export function roic(p: StatementPeriod, taxRate: number): number | null {
  if (
    !isFiniteNumber(p.ebit) ||
    !isFiniteNumber(p.totalDebt) ||
    !isFiniteNumber(p.shareholdersEquity) ||
    !isFiniteNumber(taxRate)
  ) {
    return null;
  }
  const cash = isFiniteNumber(p.cashAndEquivalents) ? p.cashAndEquivalents : 0;
  const invested = p.totalDebt + p.shareholdersEquity - cash;
  return invested > 0 ? (p.ebit * (1 - taxRate)) / invested : null;
}

/** Free cash flow: operating cash flow - capital expenditure. */
export function freeCashFlow(p: StatementPeriod): number | null {
  if (!isFiniteNumber(p.operatingCashFlow) || !isFiniteNumber(p.capex)) return null;
  return p.operatingCashFlow - Math.abs(p.capex);
}

export function fcfYield(p: StatementPeriod, marketCap: number): number | null {
  const fcf = freeCashFlow(p);
  return marketCap > 0 ? safeDivide(fcf, marketCap) : null;
}

/** Cash conversion: operating cash flow / EBITDA. */
export function ocfToEbitda(p: StatementPeriod): number | null {
  return isFiniteNumber(p.ebitda) && p.ebitda > 0
    ? safeDivide(p.operatingCashFlow, p.ebitda)
    : null;
}

export function debtToEquity(p: StatementPeriod): number | null {
  return isFiniteNumber(p.shareholdersEquity) && p.shareholdersEquity > 0
    ? safeDivide(p.totalDebt, p.shareholdersEquity)
    : null;
}

/** Price / earnings from market cap and net income; null for loss-makers. */
export function priceToEarnings(marketCap: number, netIncome: number | null | undefined): number | null {
  return isFiniteNumber(netIncome) && netIncome > 0 ? safeDivide(marketCap, netIncome) : null;
}

/**
 * PEG = P/E / (EPS growth in percent). `epsGrowth` is a fraction (0.2 = 20%).
 * Undefined for non-positive growth.
 */
export function peg(pe: number | null, epsGrowth: number | null): number | null {
  if (!isFiniteNumber(pe) || !isFiniteNumber(epsGrowth) || epsGrowth <= 0) return null;
  return pe / (epsGrowth * 100);
}
