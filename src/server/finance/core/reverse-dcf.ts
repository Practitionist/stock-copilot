import { type AnalyticsResult, insufficient, isFiniteNumber, ok } from './result.ts';

/**
 * Reverse DCF: the constant annual free-cash-flow growth rate over `years`
 * that makes the present value of cash flows (plus a Gordon-growth terminal
 * value) equal today's market capitalisation (Mauboussin & Rappaport,
 * "Expectations Investing", 2001). The discount rate and terminal growth are
 * explicit inputs and are reported back, never hidden constants.
 *
 * Equity basis: this discounts free cash flow to equity, taken as operating
 * cash flow minus capex (`freeCashFlow` in ratios.ts), against market
 * capitalisation, i.e. equity value. It is not an enterprise-value DCF: net
 * debt is neither added nor subtracted, so `discountRate` should be a cost of
 * equity, not a WACC.
 *
 * `years` (explicit forecast horizon) must be an integer >= 1; anything else
 * is reported as insufficient data rather than silently truncated.
 *
 * v2: invalid `years` (0, negative, fractional, non-finite) is rejected; v1
 * returned a value for them.
 */
export const REVERSE_DCF_FORMULA_VERSION = 'reverse-dcf@2';

export interface ReverseDcfInput {
  marketCap: number;
  baseFcf: number; // trailing free cash flow to equity (OCF - capex), same currency/unit as marketCap
  discountRate: number; // cost of equity, e.g. 0.115
  terminalGrowth: number; // e.g. 0.04, must be < discountRate
  years?: number; // integer >= 1, default 10
}

/**
 * Present value of equity free cash flows growing at `growth` for `years`,
 * plus a Gordon terminal value. Assumes validated input (see
 * `impliedFcfGrowth`, which checks `years` and r > g before calling this).
 */
export function presentValue(input: ReverseDcfInput, growth: number): number {
  const years = input.years ?? 10;
  const r = input.discountRate;
  let pv = 0;
  let fcf = input.baseFcf;
  for (let t = 1; t <= years; t += 1) {
    fcf *= 1 + growth;
    pv += fcf / Math.pow(1 + r, t);
  }
  const terminal = (fcf * (1 + input.terminalGrowth)) / (r - input.terminalGrowth);
  return pv + terminal / Math.pow(1 + r, years);
}

export function impliedFcfGrowth(
  input: ReverseDcfInput
): AnalyticsResult<{ impliedGrowth: number; discountRate: number; terminalGrowth: number; years: number }> {
  const missing: string[] = [];
  for (const key of ['marketCap', 'baseFcf', 'discountRate', 'terminalGrowth'] as const) {
    if (!isFiniteNumber(input[key])) missing.push(key);
  }
  if (missing.length) return insufficient(missing, REVERSE_DCF_FORMULA_VERSION);
  if (input.years !== undefined && !(Number.isInteger(input.years) && input.years >= 1)) {
    return insufficient(['years (must be an integer >= 1)'], REVERSE_DCF_FORMULA_VERSION);
  }
  if (input.baseFcf <= 0) return insufficient(['baseFcf (must be positive)'], REVERSE_DCF_FORMULA_VERSION);
  if (input.marketCap <= 0) return insufficient(['marketCap (must be positive)'], REVERSE_DCF_FORMULA_VERSION);
  if (input.discountRate <= input.terminalGrowth) {
    return insufficient(['discountRate must exceed terminalGrowth'], REVERSE_DCF_FORMULA_VERSION);
  }

  // PV is strictly increasing in growth, so bisection on a wide bracket is safe.
  let lo = -0.5;
  let hi = 1.5;
  if (presentValue(input, lo) > input.marketCap || presentValue(input, hi) < input.marketCap) {
    return insufficient(['implied growth outside -50%..150% per year'], REVERSE_DCF_FORMULA_VERSION);
  }
  for (let i = 0; i < 200; i += 1) {
    const mid = (lo + hi) / 2;
    if (presentValue(input, mid) < input.marketCap) lo = mid;
    else hi = mid;
    if (hi - lo < 1e-10) break;
  }
  return ok(
    {
      impliedGrowth: (lo + hi) / 2,
      discountRate: input.discountRate,
      terminalGrowth: input.terminalGrowth,
      years: input.years ?? 10,
    },
    REVERSE_DCF_FORMULA_VERSION
  );
}
