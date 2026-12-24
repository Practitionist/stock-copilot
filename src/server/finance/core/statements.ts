/**
 * Minimal statement line items needed by the textbook models. Amounts are in
 * the instrument's reporting currency (any unit, but consistent across the
 * periods passed to one function). Undefined/null means "not reported".
 */
export interface StatementPeriod {
  periodEnd: string; // ISO date
  revenue?: number | null;
  costOfRevenue?: number | null;
  grossProfit?: number | null;
  sga?: number | null; // selling, general & administrative expense
  depreciation?: number | null;
  ebit?: number | null;
  ebitda?: number | null;
  netIncome?: number | null; // from continuing operations where available
  operatingCashFlow?: number | null;
  capex?: number | null; // positive number = cash spent
  receivables?: number | null;
  currentAssets?: number | null;
  ppeNet?: number | null;
  securities?: number | null; // long-term investments / securities
  totalAssets?: number | null;
  currentLiabilities?: number | null;
  longTermDebt?: number | null;
  totalDebt?: number | null;
  totalLiabilities?: number | null;
  retainedEarnings?: number | null;
  shareholdersEquity?: number | null;
  cashAndEquivalents?: number | null;
  sharesOutstanding?: number | null;
}

export function grossProfitOf(p: StatementPeriod): number | null {
  if (typeof p.grossProfit === 'number' && Number.isFinite(p.grossProfit)) {
    return p.grossProfit;
  }
  if (
    typeof p.revenue === 'number' &&
    Number.isFinite(p.revenue) &&
    typeof p.costOfRevenue === 'number' &&
    Number.isFinite(p.costOfRevenue)
  ) {
    return p.revenue - p.costOfRevenue;
  }
  return null;
}

/**
 * View of a period whose required fields have already been checked with
 * `missingFields`. Only use after that check.
 */
export type CheckedPeriod = {
  [K in Exclude<keyof StatementPeriod, 'periodEnd'>]-?: number;
} & { periodEnd: string };

export function asChecked(period: StatementPeriod): CheckedPeriod {
  return period as unknown as CheckedPeriod;
}
