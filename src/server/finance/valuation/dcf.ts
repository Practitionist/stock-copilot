import type { DcfInput, FinanceEngine } from '../../../contracts/services.ts';
import { presentValue } from '../core/reverse-dcf.ts';
import { Dec, isNumber } from '../decimal.ts';

export const DCF_FORMULA_VERSION = 'dcf-2stage@1';

/** Outside these ranges the arithmetic still works but the answer means nothing. */
export const DCF_LIMITS = {
  growthPct: [-50, 100], discountRatePct: [1, 50], terminalGrowthPct: [-5, 10], years: [1, 30],
  /** The terminal value is divided by this gap, so a tiny one makes any price reachable. */
  minimumGapPct: 1,
} as const;

const GROWTH_STEPS = [-4, -2, 0, 2, 4] as const;
const DISCOUNT_STEPS = [-2, -1, 0, 1, 2] as const;

const inside = (v: number, [low, high]: readonly [number, number]): boolean => v >= low && v <= high;

/** Free cash flow to the firm, discounted, less net debt, per share. Negative when debt exceeds the value of the cash flows. */
function perShare(input: DcfInput, growthPct: number, discountRatePct: number): number {
  const enterpriseValue = presentValue(
    { marketCap: 0, baseFcf: input.fcf, discountRate: discountRatePct / 100, terminalGrowth: input.terminalGrowthPct / 100, years: input.years },
    growthPct / 100,
  );
  const value = (enterpriseValue - input.netDebt) / input.shares;
  return isNumber(value) ? new Dec(value).toDecimalPlaces(2).toNumber() : NaN;
}

function rejection(i: DcfInput): string | null {
  const values = [i.fcf, i.netDebt, i.shares, i.growthPct, i.years, i.terminalGrowthPct, i.discountRatePct];
  if (!values.every(isNumber)) return 'Every input must be a number.';
  if (i.shares <= 0) return 'Shares must be above zero.';
  if (i.fcf <= 0) return 'Free cash flow must be above zero. This method cannot value a business that is using up cash.';
  if (!Number.isInteger(i.years) || !inside(i.years, DCF_LIMITS.years)) return 'Years must be a whole number from 1 to 30.';
  if (!inside(i.growthPct, DCF_LIMITS.growthPct)) return 'Growth must be between -50% and 100% a year.';
  if (!inside(i.discountRatePct, DCF_LIMITS.discountRatePct)) return 'The discount rate must be between 1% and 50%.';
  if (!inside(i.terminalGrowthPct, DCF_LIMITS.terminalGrowthPct)) return 'Long-run growth must be between -5% and 10%.';
  if (i.discountRatePct <= i.terminalGrowthPct) return 'The discount rate must be higher than long-run growth.';
  if (i.discountRatePct - i.terminalGrowthPct < DCF_LIMITS.minimumGapPct) return 'The discount rate must be at least 1 point above long-run growth.';
  return null;
}

/** Sensitivity cells that would break a limit are left out rather than filled in, so the grid can hold fewer than 25 cells. */
export function dcf(input: DcfInput): ReturnType<FinanceEngine['dcf']> {
  const error = rejection(input);
  if (error) return { error };
  const valuePerShare = perShare(input, input.growthPct, input.discountRatePct);
  if (!isNumber(valuePerShare)) return { error: 'These inputs do not give a finite value.' };
  const sensitivity = GROWTH_STEPS.flatMap((g) => DISCOUNT_STEPS.flatMap((d) => {
    const cell = { growthPct: roundPct(input.growthPct + g), discountRatePct: roundPct(input.discountRatePct + d) };
    if (rejection({ ...input, ...cell })) return [];
    const value = perShare(input, cell.growthPct, cell.discountRatePct);
    return isNumber(value) ? [{ ...cell, valuePerShare: value }] : [];
  }));
  return { valuePerShare, sensitivity, formulaVersion: DCF_FORMULA_VERSION };
}

/** 7.3 + 2 is 9.3, not 9.299999999999999. */
const roundPct = (v: number): number => new Dec(v).toDecimalPlaces(6).toNumber();
