import type { ScreenQuery } from '../../../contracts/screener.ts';

export type Filter = ScreenQuery['filters'][number];
const at = (metricKey: string, operator: Filter['operator'], value: number): Filter => ({ metricKey, operator, value });

/**
 * What "low" and "high" mean when no number is given. These are starting points, not judgements, and
 * each one is shown to the user in words so it can be changed. A measure without an entry is asked about.
 */
export const LOW: Record<string, { filter: Filter; words: string }> = {
  debt_to_equity: { filter: at('debt_to_equity', 'LTE', 0.5), words: 'Low debt: debt to equity of 0.5 or less' }, promoter_pledge: { filter: at('promoter_pledge', 'LTE', 5), words: 'Low pledge: 5% or less of promoter shares pledged' },
  gross_npa: { filter: at('gross_npa', 'LTE', 3), words: 'Low gross bad loans: 3% or less' }, net_npa: { filter: at('net_npa', 'LTE', 1), words: 'Low bad loans: net bad loans of 1% or less' }, credit_cost: { filter: at('credit_cost', 'LTE', 1), words: 'Low credit cost: 1% or less' },
  pe: { filter: at('pe', 'LTE', 15), words: 'Low P/E: 15 or less' }, pb: { filter: at('pb', 'LTE', 1.5), words: 'Low P/B: 1.5 or less' }, receivable_days: { filter: at('receivable_days', 'LTE', 60), words: 'Low receivable days: 60 or less' }, inventory_days: { filter: at('inventory_days', 'LTE', 60), words: 'Low inventory days: 60 or less' },
};
export const HIGH: Record<string, { filter: Filter; words: string }> = {
  roce: { filter: at('roce', 'GTE', 20), words: 'High ROCE: 20% or more' }, roe: { filter: at('roe', 'GTE', 15), words: 'High ROE: 15% or more' }, roic: { filter: at('roic', 'GTE', 15), words: 'High ROIC: 15% or more' }, roa: { filter: at('roa', 'GTE', 10), words: 'High ROA: 10% or more' },
  gross_margin: { filter: at('gross_margin', 'GTE', 40), words: 'High gross margin: 40% or more' }, operating_margin: { filter: at('operating_margin', 'GTE', 15), words: 'High margin: operating margin of 15% or more' }, net_margin: { filter: at('net_margin', 'GTE', 10), words: 'High net margin: 10% or more' },
  revenue_growth_yoy: { filter: at('revenue_growth_yoy', 'GTE', 20), words: 'High sales growth: 20% or more in the latest year' }, profit_growth_yoy: { filter: at('profit_growth_yoy', 'GTE', 20), words: 'High profit growth: 20% or more in the latest year' },
  revenue_cagr_3y: { filter: at('revenue_cagr_3y', 'GTE', 15), words: 'High sales growth: 15% or more a year over three years' }, revenue_cagr_5y: { filter: at('revenue_cagr_5y', 'GTE', 15), words: 'High sales growth: 15% or more a year over five years' }, profit_cagr_3y: { filter: at('profit_cagr_3y', 'GTE', 15), words: 'High profit growth: 15% or more a year over three years' },
  ocf_to_ebitda: { filter: at('ocf_to_ebitda', 'GTE', 80), words: 'Good cash conversion: 80% or more' }, ocf: { filter: at('ocf', 'GT', 0), words: 'Good cash flow: cash from operations above zero' }, fcf: { filter: at('fcf', 'GT', 0), words: 'Good free cash flow: above zero' }, interest_cover: { filter: at('interest_cover', 'GTE', 5), words: 'High interest cover: 5 times or more' }, current_ratio: { filter: at('current_ratio', 'GTE', 1.5), words: 'Good current ratio: 1.5 or more' },
  promoter_holding: { filter: at('promoter_holding', 'GTE', 50), words: 'High promoter holding: 50% or more' }, piotroski_f: { filter: at('piotroski_f', 'GTE', 7), words: 'High Piotroski score: 7 or more out of 9' },
  nim: { filter: at('nim', 'GTE', 3.5), words: 'High net interest margin: 3.5% or more' }, casa: { filter: at('casa', 'GTE', 40), words: 'High CASA: 40% or more' }, capital_adequacy: { filter: at('capital_adequacy', 'GTE', 15), words: 'Strong capital: capital adequacy of 15% or more' }, provision_coverage: { filter: at('provision_coverage', 'GTE', 70), words: 'High provision coverage: 70% or more' },
};

const CR = 1e7;
/** Company size words. Their limits are in rupees, so they only make sense for Indian companies. */
export const SIZE_WORDS = /\b(?:large|mid|small)[- ]?caps?\b/i;
/** Whole phrases that carry their own meaning. Read before anything else, most specific first. */
export const PHRASES: { pattern: RegExp; filters: Filter[]; words: string }[] = [
  { pattern: /\b(?:debt[- ]?free|zero[- ]debt|no[- ]debt|without\s+(?:any\s+)?debt|(?:koi\s+)?karz[a]?\s+(?:nahi|nahin|mukt))\b/i, filters: [at('debt_to_equity', 'LTE', 0.05)], words: 'Debt free: debt to equity of 0.05 or less' },
  { pattern: /\b(?:cash[- ](?:generating|generative|positive)|generat(?:e|es|ing)\s+(?:good\s+|strong\s+|free\s+|positive\s+)*cash(?:\s*flows?)?|positive\s+(?:free\s+)?cash\s*flows?|cash\s*flow\s+positive)\b/i, filters: [at('fcf', 'GT', 0)], words: 'Cash generating: free cash flow above zero in the latest year' },
  { pattern: /\b(?:profitable|profit[- ]making|munafe\s+(?:wali|mein))\b/i, filters: [at('net_income', 'GT', 0)], words: 'Profitable: net profit above zero' },
  { pattern: /\bloss[- ]making\b/i, filters: [at('net_income', 'LT', 0)], words: 'Loss making: net profit below zero' },
  { pattern: /\blarge[- ]?caps?\b/i, filters: [at('market_cap', 'GTE', 1e5 * CR)], words: 'Large cap: market value of ₹1 lakh crore or more' },
  { pattern: /\bmid[- ]?caps?\b/i, filters: [at('market_cap', 'GTE', 30_000 * CR), at('market_cap', 'LT', 1e5 * CR)], words: 'Mid cap: market value from ₹30,000 crore to ₹1 lakh crore' },
  { pattern: /\bsmall[- ]?caps?\b/i, filters: [at('market_cap', 'LT', 30_000 * CR)], words: 'Small cap: market value below ₹30,000 crore' },
];

/** Understood as words, but this screener has no filter for them. */
export const UNSUPPORTED: [RegExp, string][] = [
  [/\bdividends?(?:\s+(?:yield|paying))?\b/i, 'dividends are not in the screener yet'],
  [/\b(?:under|over)valued\b|\bcheap\b|\bmultibaggers?\b/i, 'that is an opinion. Try a measure such as "P/E below 20"'],
  [/\b(?:pharma\w*|fmcg|auto(?:mobile)?s?|chemicals?|cement|steel|metals?|textiles?|telecom|infra\w*|real\s+estate|power|energy|software|technology|it(?=\s*(?:sector|$)))\b(?:\s+sector)?/i, 'choose the sector from the sector list'],
];
export const LENDER_WORDS = /\b(?:private\s+|public\s+sector\s+|psu\s+)?(?:banks?|nbfcs?|lenders?|finance\s+companies)\b/i;
export const LENDER_KEYS = new Set(['nim', 'gross_npa', 'net_npa', 'provision_coverage', 'capital_adequacy', 'casa', 'cost_of_funds', 'credit_cost']);
