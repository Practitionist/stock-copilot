export interface ReverseDcfAssumptions { discountRatePct: number; terminalGrowthPct: number; years: number }

/**
 * Our judgement, not data: nominal cost of equity and long-run nominal growth per currency.
 * They are part of the formula version of `implied_fcf_growth`, so every stored value says which pair produced it.
 */
export const REVERSE_DCF_ASSUMPTIONS: Readonly<Record<string, ReverseDcfAssumptions | undefined>> = {
  INR: { discountRatePct: 12, terminalGrowthPct: 5, years: 10 },
  USD: { discountRatePct: 9, terminalGrowthPct: 2.5, years: 10 },
};
