import { asChecked, grossProfitOf, type StatementPeriod } from './statements.ts';
import {
  type AnalyticsResult,
  insufficient,
  isFiniteNumber,
  missingFields,
  ok,
} from './result.ts';

/**
 * Piotroski F-Score (0-9).
 * Source: J. D. Piotroski, "Value Investing: The Use of Historical Financial
 * Statement Information to Separate Winners from Losers", Journal of
 * Accounting Research 38 (Supplement), 2000, pp. 1-41.
 *
 * Profitability: ROA > 0, CFO > 0, delta ROA > 0, CFO/assets > ROA (accrual).
 * Leverage/liquidity: delta (LTD / avg assets) < 0, delta current ratio > 0,
 * no equity issued. Operating efficiency: delta gross margin > 0,
 * delta asset turnover > 0.
 *
 * Piotroski scales by beginning-of-year total assets, and measures leverage as
 * long-term debt over average total assets. Both need the period before
 * `prior`. When `priorPrior` is not supplied, each year's own year-end total
 * assets are used instead, for the ROA/CFO/turnover scaling and for both
 * years of the leverage ratio (so the two years are always compared on the
 * same basis), and the approximation is reported in `assumptions`.
 *
 * Leverage signal: a firm with no long-term debt in either year (0 -> 0) has
 * not decreased leverage and earns no point, as in the original paper, where
 * the signal is 1 only if the ratio fell.
 *
 * v2: without `priorPrior`, the leverage signal compared a two-year average
 * (current year) with a year-end figure (prior year); both years now use
 * year-end total assets.
 */
export const PIOTROSKI_FORMULA_VERSION = 'piotroski@2';

export interface PiotroskiSignals {
  roaPositive: boolean;
  cfoPositive: boolean;
  roaImproved: boolean;
  accrualQuality: boolean;
  leverageDecreased: boolean;
  liquidityImproved: boolean;
  noEquityIssued: boolean;
  grossMarginImproved: boolean;
  assetTurnoverImproved: boolean;
}

export interface PiotroskiValue {
  score: number;
  signals: PiotroskiSignals;
  assumptions: string[];
}

const REQUIRED = [
  'netIncome',
  'operatingCashFlow',
  'totalAssets',
  'longTermDebt',
  'currentAssets',
  'currentLiabilities',
  'sharesOutstanding',
  'revenue',
] as const;

export function piotroskiFScore(input: {
  current: StatementPeriod;
  prior: StatementPeriod;
  priorPrior?: Pick<StatementPeriod, 'totalAssets'>;
}): AnalyticsResult<PiotroskiValue> {
  const missing = [
    ...missingFields(input.current, REQUIRED, 'current.'),
    ...missingFields(input.prior, REQUIRED, 'prior.'),
  ];
  const gpT = grossProfitOf(input.current);
  const gpP = grossProfitOf(input.prior);
  if (gpT === null) missing.push('current.grossProfit|costOfRevenue');
  if (gpP === null) missing.push('prior.grossProfit|costOfRevenue');
  if (missing.length > 0) return insufficient(missing, PIOTROSKI_FORMULA_VERSION);

  const t = asChecked(input.current);
  const p = asChecked(input.prior);
  const assumptions: string[] = [];

  const hasPriorPrior = isFiniteNumber(input.priorPrior?.totalAssets);
  const beginT = p.totalAssets; // beginning of current year = end of prior year
  const beginP = hasPriorPrior ? (input.priorPrior!.totalAssets as number) : p.totalAssets;
  const scaleT = hasPriorPrior ? beginT : t.totalAssets;
  const scaleP = beginP;
  if (!hasPriorPrior) {
    assumptions.push(
      'priorPrior.totalAssets not supplied: ratios scaled by year-end assets instead of beginning-of-year assets'
    );
    assumptions.push(
      'priorPrior.totalAssets not supplied: leverage measured as long-term debt / year-end total assets in both years instead of average total assets'
    );
  }
  // Leverage denominators: average assets when both averages are available,
  // otherwise year-end assets for both years (never one of each).
  const avgT = hasPriorPrior ? (t.totalAssets + p.totalAssets) / 2 : t.totalAssets;
  const avgP = hasPriorPrior
    ? (p.totalAssets + (input.priorPrior!.totalAssets as number)) / 2
    : p.totalAssets;

  if (scaleT === 0 || scaleP === 0 || avgT === 0 || avgP === 0) {
    return insufficient(['totalAssets (zero)'], PIOTROSKI_FORMULA_VERSION);
  }
  if (t.currentLiabilities === 0 || p.currentLiabilities === 0) {
    return insufficient(['currentLiabilities (zero)'], PIOTROSKI_FORMULA_VERSION);
  }
  if (t.revenue === 0 || p.revenue === 0) {
    return insufficient(['revenue (zero)'], PIOTROSKI_FORMULA_VERSION);
  }

  const roaT = t.netIncome / scaleT;
  const roaP = p.netIncome / scaleP;
  const cfoScaledT = t.operatingCashFlow / scaleT;

  const signals: PiotroskiSignals = {
    roaPositive: roaT > 0,
    cfoPositive: t.operatingCashFlow > 0,
    roaImproved: roaT > roaP,
    accrualQuality: cfoScaledT > roaT,
    leverageDecreased: t.longTermDebt / avgT < p.longTermDebt / avgP,
    liquidityImproved:
      t.currentAssets / t.currentLiabilities >
      p.currentAssets / p.currentLiabilities,
    noEquityIssued: t.sharesOutstanding <= p.sharesOutstanding,
    grossMarginImproved: (gpT as number) / t.revenue > (gpP as number) / p.revenue,
    assetTurnoverImproved: t.revenue / scaleT > p.revenue / scaleP,
  };

  const score = Object.values(signals).filter(Boolean).length;
  return ok({ score, signals, assumptions }, PIOTROSKI_FORMULA_VERSION);
}
