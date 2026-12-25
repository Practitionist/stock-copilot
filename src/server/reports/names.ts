import type { LineItem } from '../../contracts/metrics.ts';

/** Our lines as the review screen names them, with what they mean. */
const NAMES: Partial<Record<LineItem, [label: string, plain: string]>> = {
  revenue: ['Revenue', 'Sales from the business itself, without other income. For a bank or lender, income after the interest it pays'], costOfRevenue: ['Cost of sales', 'Direct cost of what was sold'], grossProfit: ['Gross profit', 'Sales less their direct cost'],
  ebit: ['Operating profit (EBIT)', 'Revenue less all expenses, before interest and other income'], depreciation: ['Depreciation', 'Yearly cost of using up buildings, machines and software'], interestExpense: ['Interest paid', 'Finance costs for the year'],
  pretaxIncome: ['Profit before tax', 'Profit after all costs, before income tax'], taxExpense: ['Tax', 'Current and deferred tax for the year'], netIncome: ['Net profit', 'Profit for the shareholders of the company'], eps: ['Earnings per share', 'Basic, in rupees for each share'],
  receivables: ['Owed by customers', 'Trade receivables'], inventory: ['Stock', 'Inventories'], currentAssets: ['Current assets', 'What should turn into cash within a year'], ppeNet: ['Buildings and equipment', 'Property, plant and equipment'], securities: ['Investments', 'Shares, bonds and similar'],
  totalAssets: ['Total assets', 'Everything the company owns'], cashAndEquivalents: ['Cash', 'Cash and what can be turned into cash at once'], currentLiabilities: ['Current liabilities', 'Bills due within a year'], longTermDebt: ['Long-term debt', 'Borrowing due after more than a year'], totalDebt: ['Total debt', 'All borrowing, without leases'],
  totalLiabilities: ['Total liabilities', 'Everything the company owes'], shareholdersEquity: ['Shareholders’ money', 'Share capital and reserves'], minorityInterest: ['Owners of part of its subsidiaries', 'Also called non-controlling interests'],
  operatingCashFlow: ['Cash from operations', 'Cash the business actually brought in'], capex: ['Spent on buildings and equipment', 'Cash paid for property, plant and equipment'],
  interestIncome: ['Interest earned', 'Interest on loans and investments'], netInterestIncome: ['Net interest income', 'Interest earned less interest paid'], provisions: ['Set aside for bad loans', 'Impairment charged in the year'], netAdvances: ['Loans', 'After money set aside'], deposits: ['Deposits', 'Money customers keep with it'], borrowings: ['Borrowing', 'Debt other than deposits'],
};
/** Banks print a total of all they earned. We take away the interest they pay, so the name has to say it. */
export const REVENUE_OF_LENDER = 'Revenue after interest paid';
export const lineName = (item: LineItem): { label: string; plain: string } => { const [label, plain] = NAMES[item] ?? [item, '']; return { label, plain }; };
export const NAMED = Object.keys(NAMES) as LineItem[];
export const yearLabel = (end: string): string => `FY${Date.parse(end) && Number(end.slice(5, 7)) > 3 ? Number(end.slice(0, 4)) + 1 : end.slice(0, 4)}`;
