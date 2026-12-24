import { asChecked, grossProfitOf, type StatementPeriod } from './statements.ts';
import {
  type AnalyticsResult,
  insufficient,
  isFiniteNumber,
  missingFields,
  ok,
  safeDivide,
} from './result.ts';

/**
 * Beneish M-Score, 8-variable model.
 * Source: M. D. Beneish, "The Detection of Earnings Manipulation",
 * Financial Analysts Journal 55(5), 1999, pp. 24-36.
 *
 *   M = -4.84 + 0.920 DSRI + 0.528 GMI + 0.404 AQI + 0.892 SGI + 0.115 DEPI
 *       - 0.172 SGAI + 4.679 TATA - 0.327 LVGI
 *
 * Beneish's cut-off for the 8-variable model is -1.78: scores above it
 * classify the firm as a likely manipulator. (-2.22 is the cut-off commonly
 * quoted for the 5-variable variant; it is not used here.)
 */
export const BENEISH_FORMULA_VERSION = 'beneish-8var@1';
export const BENEISH_THRESHOLD = -1.78;

export interface BeneishComponents {
  dsri: number;
  gmi: number;
  aqi: number;
  sgi: number;
  depi: number;
  sgai: number;
  lvgi: number;
  tata: number;
}

export interface BeneishValue {
  mScore: number;
  components: BeneishComponents;
  threshold: number;
  likelyManipulator: boolean;
  assumptions: string[];
}

const REQUIRED = [
  'revenue',
  'receivables',
  'currentAssets',
  'ppeNet',
  'totalAssets',
  'depreciation',
  'sga',
  'currentLiabilities',
  'longTermDebt',
] as const;

export function beneishMScore(
  current: StatementPeriod,
  prior: StatementPeriod
): AnalyticsResult<BeneishValue> {
  const missing = [
    ...missingFields(current, REQUIRED, 'current.'),
    ...missingFields(prior, REQUIRED, 'prior.'),
  ];
  if (!isFiniteNumber(current.netIncome)) missing.push('current.netIncome');
  if (!isFiniteNumber(current.operatingCashFlow)) {
    missing.push('current.operatingCashFlow');
  }
  const gpT = grossProfitOf(current);
  const gpP = grossProfitOf(prior);
  if (gpT === null) missing.push('current.grossProfit|costOfRevenue');
  if (gpP === null) missing.push('prior.grossProfit|costOfRevenue');
  if (missing.length > 0) {
    return insufficient(missing, BENEISH_FORMULA_VERSION);
  }

  const assumptions: string[] = [];
  const secT = isFiniteNumber(current.securities) ? current.securities : 0;
  const secP = isFiniteNumber(prior.securities) ? prior.securities : 0;
  if (!isFiniteNumber(current.securities) || !isFiniteNumber(prior.securities)) {
    assumptions.push('securities not reported; treated as 0 in AQI');
  }

  // Presence of every field used below was checked above.
  const t = asChecked(current);
  const p = asChecked(prior);

  const dsri = safeDivide(
    safeDivide(t.receivables, t.revenue),
    safeDivide(p.receivables, p.revenue)
  );
  const gmi = safeDivide(
    safeDivide(gpP, p.revenue),
    safeDivide(gpT, t.revenue)
  );
  const aqi = safeDivide(
    1 - (t.currentAssets + t.ppeNet + secT) / t.totalAssets,
    1 - (p.currentAssets + p.ppeNet + secP) / p.totalAssets
  );
  const sgi = safeDivide(t.revenue, p.revenue);
  const depi = safeDivide(
    safeDivide(p.depreciation, p.depreciation + p.ppeNet),
    safeDivide(t.depreciation, t.depreciation + t.ppeNet)
  );
  const sgai = safeDivide(
    safeDivide(t.sga, t.revenue),
    safeDivide(p.sga, p.revenue)
  );
  const lvgi = safeDivide(
    safeDivide(t.currentLiabilities + t.longTermDebt, t.totalAssets),
    safeDivide(p.currentLiabilities + p.longTermDebt, p.totalAssets)
  );
  const tata = safeDivide(t.netIncome - t.operatingCashFlow, t.totalAssets);

  const components = { dsri, gmi, aqi, sgi, depi, sgai, lvgi, tata };
  const undefinedComponents = Object.entries(components)
    .filter(([, v]) => v === null)
    .map(([k]) => `component.${k} (zero denominator)`);
  if (undefinedComponents.length > 0) {
    return insufficient(undefinedComponents, BENEISH_FORMULA_VERSION);
  }
  const c = components as BeneishComponents;

  const mScore =
    -4.84 +
    0.92 * c.dsri +
    0.528 * c.gmi +
    0.404 * c.aqi +
    0.892 * c.sgi +
    0.115 * c.depi -
    0.172 * c.sgai +
    4.679 * c.tata -
    0.327 * c.lvgi;

  return ok(
    {
      mScore,
      components: c,
      threshold: BENEISH_THRESHOLD,
      likelyManipulator: mScore > BENEISH_THRESHOLD,
      assumptions,
    },
    BENEISH_FORMULA_VERSION
  );
}
