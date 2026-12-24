/**
 * The closed list of metric keys. Storage (MetricValue.key), the screener, thesis claims and the
 * AI tools all use these keys, so nothing can reference a metric the finance engine does not compute.
 */
export type MetricUnit = 'percent' | 'ratio' | 'currency' | 'score' | 'days' | 'count';
export type EntityKind = 'GENERAL' | 'BANK' | 'NBFC' | 'INSURER';
export type MetricGroup = 'growth' | 'profitability' | 'cash' | 'balance' | 'valuation' | 'forensic' | 'lender' | 'ownership';
export interface MetricDefinition {
  key: string; label: string; plain: string; unit: MetricUnit; group: MetricGroup;
  appliesTo: readonly EntityKind[]; higherIsBetter: boolean | null;
}
const NON_FIN = ['GENERAL'] as const;
const ALL = ['GENERAL', 'BANK', 'NBFC', 'INSURER'] as const;
const LEND = ['BANK', 'NBFC'] as const;
const m = (key: string, label: string, plain: string, unit: MetricUnit, group: MetricGroup, appliesTo: readonly EntityKind[], higherIsBetter: boolean | null) =>
  ({ key, label, plain, unit, group, appliesTo, higherIsBetter });

export const METRICS = [
  m('revenue', 'Revenue', 'Total sales for the period', 'currency', 'growth', ALL, true),
  m('net_income', 'Net profit', 'Profit left after all costs and tax', 'currency', 'growth', ALL, true),
  m('revenue_growth_yoy', 'Revenue growth (YoY)', 'Sales compared with the same period a year earlier', 'percent', 'growth', ALL, true),
  m('profit_growth_yoy', 'Profit growth (YoY)', 'Profit compared with the same period a year earlier', 'percent', 'growth', ALL, true),
  m('revenue_cagr_3y', 'Revenue growth (3-yr a year)', 'Average yearly sales growth over three years', 'percent', 'growth', ALL, true),
  m('revenue_cagr_5y', 'Revenue growth (5-yr a year)', 'Average yearly sales growth over five years', 'percent', 'growth', ALL, true),
  m('profit_cagr_3y', 'Profit growth (3-yr a year)', 'Average yearly profit growth over three years', 'percent', 'growth', ALL, true),
  m('gross_margin', 'Gross margin', 'What is left from each sale after direct costs', 'percent', 'profitability', NON_FIN, true),
  m('operating_margin', 'Operating margin (EBIT)', 'What is left from each sale after running costs and depreciation. Indian sites often show it before depreciation, which looks higher', 'percent', 'profitability', NON_FIN, true),
  m('net_margin', 'Net margin', 'Profit kept from each unit of sales', 'percent', 'profitability', ALL, true),
  m('roce', 'ROCE', 'Yearly return on the money used in the business', 'percent', 'profitability', NON_FIN, true),
  m('roe', 'ROE', 'Yearly return on shareholders’ money', 'percent', 'profitability', ALL, true),
  m('roic', 'ROIC', 'After-tax return on invested money', 'percent', 'profitability', NON_FIN, true),
  m('roa', 'ROA', 'Yearly return on everything the company owns', 'percent', 'profitability', ALL, true),
  m('ocf', 'Cash from operations', 'Cash the business actually brought in', 'currency', 'cash', NON_FIN, true),
  m('fcf', 'Free cash flow', 'Cash left after investing in the business', 'currency', 'cash', NON_FIN, true),
  m('ocf_to_ebitda', 'Cash conversion', 'Share of profit before depreciation, interest and tax that arrived as cash', 'percent', 'cash', NON_FIN, true),
  m('ocf_to_net_income', 'Cash vs profit', 'Cash earned for each unit of reported profit', 'ratio', 'cash', NON_FIN, true),
  m('receivable_days', 'Receivable days', 'How long customers take to pay', 'days', 'cash', NON_FIN, false),
  m('inventory_days', 'Inventory days', 'How long stock sits before it is sold', 'days', 'cash', NON_FIN, false),
  m('debt_to_equity', 'Debt to equity', 'Borrowing compared with shareholders’ money', 'ratio', 'balance', NON_FIN, false),
  m('interest_cover', 'Interest cover', 'How many times profit covers interest', 'ratio', 'balance', NON_FIN, true),
  m('current_ratio', 'Current ratio', 'Short-term assets compared with short-term bills', 'ratio', 'balance', NON_FIN, null),
  m('market_cap', 'Market value', 'What the market says the whole company is worth', 'currency', 'valuation', ALL, null),
  m('pe', 'P/E', 'Price paid for each unit of yearly profit', 'ratio', 'valuation', ALL, null),
  m('pb', 'P/B', 'Price compared with book value', 'ratio', 'valuation', ALL, null),
  m('fcf_yield', 'Free cash flow yield', 'Free cash flow compared with market value', 'percent', 'valuation', NON_FIN, null),
  m('implied_fcf_growth', 'Growth already in the price', 'Yearly cash growth today’s price assumes for 10 years', 'percent', 'valuation', NON_FIN, null),
  m('beneish_m', 'Beneish M-Score', 'Accounting patterns often seen in past misstatements; above −1.78 deserves a closer look', 'score', 'forensic', NON_FIN, false),
  m('piotroski_f', 'Piotroski F-Score', 'Nine yes/no checks of financial strength', 'score', 'forensic', NON_FIN, true),
  m('altman_z', 'Altman Z″', 'Distance from financial distress: above 2.60 is comfortable, below 1.10 is stressed', 'score', 'forensic', NON_FIN, true),
  m('accruals_ratio', 'Accruals ratio', 'Profit that has not turned into cash, relative to assets', 'percent', 'forensic', NON_FIN, false),
  m('nim', 'Net interest margin', 'What the lender earns on its loans and investments after paying for its money', 'percent', 'lender', LEND, true),
  m('gross_npa', 'Gross bad loans', 'Share of loans that have stopped being repaid', 'percent', 'lender', LEND, false),
  m('net_npa', 'Net bad loans', 'Bad loans after money already set aside', 'percent', 'lender', LEND, false),
  m('provision_coverage', 'Provision coverage', 'Share of bad loans already set aside for', 'percent', 'lender', LEND, true),
  m('capital_adequacy', 'Capital adequacy', 'Safety cushion compared with risky assets', 'percent', 'lender', LEND, true),
  m('casa', 'CASA ratio', 'Share of deposits in low-cost accounts', 'percent', 'lender', ['BANK'], true),
  m('cost_of_funds', 'Cost of funds', 'Average rate the lender pays for its money', 'percent', 'lender', LEND, false),
  m('credit_cost', 'Credit cost', 'Yearly loss provisions compared with loans', 'percent', 'lender', LEND, false),
  m('promoter_holding', 'Promoter holding', 'Share owned by the founders or controlling group', 'percent', 'ownership', ALL, null),
  m('promoter_pledge', 'Promoter pledge', 'Share of promoter holding used as loan security', 'percent', 'ownership', ALL, false),
] as const satisfies readonly MetricDefinition[];

export const METRIC_BY_KEY: ReadonlyMap<string, MetricDefinition> = new Map(METRICS.map((d) => [d.key, d]));
export const METRIC_KEYS: readonly string[] = METRICS.map((d) => d.key);
export const isMetricKey = (key: string): boolean => METRIC_BY_KEY.has(key);

/** Normalised statement line items. Amounts are absolute, in the statement currency. Null = not reported. */
export const LINE_ITEMS = [
  'revenue', 'costOfRevenue', 'grossProfit', 'sga', 'depreciation', 'ebit', 'ebitda', 'interestExpense', 'taxExpense', 'pretaxIncome',
  'netIncome', 'eps', 'operatingCashFlow', 'capex', 'receivables', 'inventory', 'currentAssets', 'ppeNet', 'securities', 'totalAssets',
  'currentLiabilities', 'longTermDebt', 'totalDebt', 'totalLiabilities', 'retainedEarnings', 'shareholdersEquity', 'minorityInterest',
  'cashAndEquivalents', 'sharesOutstanding',
  // lenders
  'interestIncome', 'netInterestIncome', 'averageEarningAssets', 'grossAdvances', 'grossNpaAmount', 'netNpaAmount', 'netAdvances',
  'provisions', 'riskWeightedAssets', 'totalCapital', 'deposits', 'casaDeposits', 'borrowings',
] as const;
export type LineItem = (typeof LINE_ITEMS)[number];
export type StatementItems = Partial<Record<LineItem, number | null>>;
