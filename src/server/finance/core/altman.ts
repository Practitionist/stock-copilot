import { asChecked, type StatementPeriod } from './statements.ts';
import { type AnalyticsResult, insufficient, missingFields, ok } from './result.ts';

/**
 * Altman Z-score family.
 * Sources: E. I. Altman, "Financial Ratios, Discriminant Analysis and the
 * Prediction of Corporate Bankruptcy", Journal of Finance 23(4), 1968;
 * E. I. Altman, "Predicting Financial Distress of Companies: Revisiting the
 * Z-Score and ZETA Models", 2000 (Z'' for non-manufacturers and emerging
 * markets).
 *
 * Z   (public manufacturers) = 1.2 X1 + 1.4 X2 + 3.3 X3 + 0.6 X4 + 1.0 X5
 *     X4 = market value of equity / total liabilities. Zones: > 2.99 safe,
 *     1.81-2.99 grey, < 1.81 distress.
 * Z'' (non-manufacturers)    = 6.56 X1 + 3.26 X2 + 6.72 X3 + 1.05 X4
 *     X4 = book equity / total liabilities. Zones: > 2.60 safe, 1.10-2.60
 *     grey, < 1.10 distress.
 * EM score (emerging markets) = 3.25 + Z''. Source: E. I. Altman, "An
 *     emerging market credit scoring system for corporate bonds", Emerging
 *     Markets Review 6(4), 2005, pp. 311-323. The constant 3.25 standardises
 *     the score so that zero corresponds to a D (default) rating; the zones
 *     are the Z'' cut-offs shifted by 3.25: > 5.85 (2.60 + 3.25) safe,
 *     4.35-5.85 grey, < 4.35 (1.10 + 3.25) distress. Deriving them this way
 *     keeps the Z'' and EM zones in agreement for the same firm.
 *
 * X1 = working capital / total assets, X2 = retained earnings / total assets,
 * X3 = EBIT / total assets, X5 = sales / total assets.
 */
// v2: EM distress cut-off corrected from 4.15 to 4.35 (= 1.10 + 3.25).
export const ALTMAN_FORMULA_VERSION = 'altman@2';

export type AltmanVariant = 'z' | 'z-double-prime' | 'em';
export type AltmanZone = 'safe' | 'grey' | 'distress';

export interface AltmanValue {
  variant: AltmanVariant;
  score: number;
  zone: AltmanZone;
  ratios: { x1: number; x2: number; x3: number; x4: number; x5?: number };
}

/** Zone cut-offs per variant (exclusive: above `safe` is safe, below `distress` is distress). */
export const ALTMAN_ZONES: Readonly<Record<AltmanVariant, { safe: number; distress: number }>> = {
  z: { safe: 2.99, distress: 1.81 },
  'z-double-prime': { safe: 2.6, distress: 1.1 },
  // Z'' cut-offs + 3.25 (Altman 2005).
  em: { safe: 5.85, distress: 4.35 },
};
const ZONES = ALTMAN_ZONES;

function zoneOf(variant: AltmanVariant, score: number): AltmanZone {
  const z = ZONES[variant];
  if (score > z.safe) return 'safe';
  if (score < z.distress) return 'distress';
  return 'grey';
}

const BASE = [
  'currentAssets',
  'currentLiabilities',
  'retainedEarnings',
  'ebit',
  'totalAssets',
  'totalLiabilities',
] as const;

export function altmanZ(
  period: StatementPeriod,
  options: { variant: AltmanVariant; marketValueOfEquity?: number | null }
): AnalyticsResult<AltmanValue> {
  const { variant } = options;
  const extra =
    variant === 'z'
      ? (['revenue'] as const)
      : (['shareholdersEquity'] as const);
  const missing = [
    ...missingFields(period, BASE),
    ...missingFields(period, extra),
  ];
  if (
    variant === 'z' &&
    !(typeof options.marketValueOfEquity === 'number' &&
      Number.isFinite(options.marketValueOfEquity))
  ) {
    missing.push('marketValueOfEquity');
  }
  if (missing.length > 0) return insufficient(missing, ALTMAN_FORMULA_VERSION);

  const p = asChecked(period);
  if (p.totalAssets === 0 || p.totalLiabilities === 0) {
    return insufficient(['totalAssets|totalLiabilities (zero)'], ALTMAN_FORMULA_VERSION);
  }

  const x1 = (p.currentAssets - p.currentLiabilities) / p.totalAssets;
  const x2 = p.retainedEarnings / p.totalAssets;
  const x3 = p.ebit / p.totalAssets;

  if (variant === 'z') {
    const x4 = (options.marketValueOfEquity as number) / p.totalLiabilities;
    const x5 = p.revenue / p.totalAssets;
    const score = 1.2 * x1 + 1.4 * x2 + 3.3 * x3 + 0.6 * x4 + 1.0 * x5;
    return ok(
      { variant, score, zone: zoneOf(variant, score), ratios: { x1, x2, x3, x4, x5 } },
      ALTMAN_FORMULA_VERSION
    );
  }

  const x4 = p.shareholdersEquity / p.totalLiabilities;
  const zpp = 6.56 * x1 + 3.26 * x2 + 6.72 * x3 + 1.05 * x4;
  const score = variant === 'em' ? zpp + 3.25 : zpp;
  // The EM zones are the Z'' zones shifted by 3.25, so classify on Z'' itself:
  // identical by construction, and immune to floating-point rounding at the
  // boundaries (1.1 + 3.25 vs zpp + 3.25).
  return ok(
    { variant, score, zone: zoneOf('z-double-prime', zpp), ratios: { x1, x2, x3, x4 } },
    ALTMAN_FORMULA_VERSION
  );
}
