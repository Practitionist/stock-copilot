import { z } from 'zod';
import { LINE_ITEMS, type LineItem, type StatementItems } from '../../../../contracts/metrics.ts';
import type { ProviderBar, ProviderEvent, ProviderFiling, ProviderProfile, ProviderShareholding, ProviderStatement } from '../types';

/**
 * ASSUMED WIRE FORMAT. No Indian data vendor has been signed, so this is our own idea of a reasonable REST
 * shape, not any vendor's documented API. When a contract exists, change the schemas and the FIELD_MAP in
 * this file; nothing outside this folder depends on them.
 *
 * Assumed endpoints, all GET with `Authorization: Bearer <key>`, companies addressed by ISIN:
 *   /companies/{isin}                       profile
 *   /companies/{isin}/statements            every period, every revision
 *   /companies/{isin}/shareholding
 *   /companies/{isin}/events
 *   /companies/{isin}/filings
 *   /companies/{isin}/bars?from=&to=        end-of-day prices
 * Assumed units: amounts in rupees multiplied by `unitMultiplier` (vendors often quote crore = 10000000).
 */
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const pct = z.number().min(0).max(100).nullish();
const link = z.url({ protocol: /^https$/ }).nullish();
const list = <T extends z.ZodType>(item: T) => z.object({ data: z.array(item) });

export const profileSchema = z.object({ data: z.object({ name: z.string(), companyType: z.enum(['general', 'bank', 'nbfc', 'insurer']), sector: z.string().nullish(), industry: z.string().nullish() }) });
export const statementsSchema = list(z.object({
  basis: z.enum(['consolidated', 'standalone']), period: z.enum(['annual', 'quarter']), periodEnd: date, fiscalLabel: z.string().min(1).max(40), currency: z.string().length(3),
  unitMultiplier: z.number().positive(), revision: z.number().int().min(1), publishedAt: date, sourceUrl: link, lines: z.record(z.string(), z.number().finite().nullable()),
}));
export const shareholdingSchema = list(z.object({ periodEnd: date, promoter: pct, promoterPledged: pct, fii: pct, dii: pct, public: pct, sourceUrl: link }));
export const eventsSchema = list(z.object({ type: z.enum(['results', 'dividend', 'split', 'bonus', 'agm', 'auditor_change', 'management_change', 'other']), title: z.string().min(1).max(300), date, sourceUrl: link }));
export const filingsSchema = list(z.object({ id: z.string().min(1).max(200), type: z.enum(['annual_report', 'quarterly_report', 'transcript', 'presentation', 'other']), title: z.string().min(1).max(300), periodEnd: date.nullish(), publishedAt: date.nullish(), url: z.url({ protocol: /^https$/ }) }));
export const barsSchema = list(z.object({ date, open: z.number().positive(), high: z.number().positive(), low: z.number().positive(), close: z.number().positive(), adjClose: z.number().positive().nullish(), volume: z.number().int().nonnegative() }));

/** Vendor line name -> ours. An unknown vendor line is ignored; a missing one stays "not available". */
export const FIELD_MAP: Readonly<Record<string, LineItem>> = {
  revenue_from_operations: 'revenue', cost_of_goods_sold: 'costOfRevenue', gross_profit: 'grossProfit', selling_general_admin: 'sga', depreciation_amortisation: 'depreciation',
  operating_profit: 'ebit', ebitda: 'ebitda', finance_costs: 'interestExpense', tax_expense: 'taxExpense', profit_before_tax: 'pretaxIncome', net_profit_to_owners: 'netIncome', diluted_eps: 'eps',
  cash_from_operations: 'operatingCashFlow', capital_expenditure: 'capex', trade_receivables: 'receivables', inventories: 'inventory', current_assets: 'currentAssets', net_fixed_assets: 'ppeNet',
  non_current_investments: 'securities', total_assets: 'totalAssets', current_liabilities: 'currentLiabilities', long_term_borrowings: 'longTermDebt', total_borrowings: 'totalDebt', total_liabilities: 'totalLiabilities',
  retained_earnings: 'retainedEarnings', equity_to_owners: 'shareholdersEquity', non_controlling_interest: 'minorityInterest', cash_and_equivalents: 'cashAndEquivalents', shares_outstanding: 'sharesOutstanding',
  interest_earned: 'interestIncome', net_interest_income: 'netInterestIncome', average_earning_assets: 'averageEarningAssets', gross_advances: 'grossAdvances', gross_npa: 'grossNpaAmount', net_npa: 'netNpaAmount',
  net_advances: 'netAdvances', provisions: 'provisions', risk_weighted_assets: 'riskWeightedAssets', total_capital: 'totalCapital', deposits: 'deposits', casa_deposits: 'casaDeposits', borrowings: 'borrowings',
};
/** Lines that are not money, so the unit multiplier must not touch them. */
const NOT_MONEY: ReadonlySet<LineItem> = new Set(['eps', 'sharesOutstanding']);

export function mapStatements(raw: unknown, source: string): ProviderStatement[] {
  return statementsSchema.parse(raw).data
    .sort((a, b) => a.periodEnd.localeCompare(b.periodEnd) || a.revision - b.revision)
    .map((s) => {
      const items: StatementItems = {};
      for (const [line, value] of Object.entries(s.lines)) {
        const item = FIELD_MAP[line];
        if (item && LINE_ITEMS.includes(item)) items[item] = value === null || NOT_MONEY.has(item) ? value : value * s.unitMultiplier;
      }
      return { basis: s.basis === 'consolidated' ? 'CONSOLIDATED' : 'STANDALONE', periodType: s.period === 'annual' ? 'ANNUAL' : 'QUARTER', periodEnd: s.periodEnd, fiscalLabel: s.fiscalLabel, currency: s.currency, items, source: `${source} (revision ${s.revision})`, sourceUrl: s.sourceUrl ?? null, filedAt: s.publishedAt, filingRef: null };
    });
}
export function mapProfile(raw: unknown): ProviderProfile {
  const { data } = profileSchema.parse(raw);
  const types = { general: 'GENERAL', bank: 'BANK', nbfc: 'NBFC', insurer: 'INSURER' } as const;
  return { name: data.name, entityType: types[data.companyType], sector: data.sector ?? null, industry: data.industry ?? null, about: null, aboutSource: null };
}
export const mapShareholding = (raw: unknown): ProviderShareholding[] => shareholdingSchema.parse(raw).data.map((s) => ({ periodEnd: s.periodEnd, promoterPct: s.promoter ?? null, promoterPledgedPct: s.promoterPledged ?? null, fiiPct: s.fii ?? null, diiPct: s.dii ?? null, publicPct: s.public ?? null, sourceUrl: s.sourceUrl ?? null }));
export const mapEvents = (raw: unknown): ProviderEvent[] => eventsSchema.parse(raw).data.map((e) => ({ type: e.type.toUpperCase(), title: e.title, date: e.date, sourceUrl: e.sourceUrl ?? null }));
/** Documents stay on the vendor's site: our fetcher only reads SEC hosts, so `hasDocument` is false. */
export const mapFilings = (raw: unknown): ProviderFiling[] => filingsSchema.parse(raw).data.map((f) => ({ externalId: f.id, type: f.type.toUpperCase(), form: null, title: f.title, periodEnd: f.periodEnd ?? null, filedAt: f.publishedAt ?? null, sourceUrl: f.url, hasDocument: false }));
export const mapBars = (raw: unknown): ProviderBar[] => barsSchema.parse(raw).data.map((b) => ({ ...b, adjClose: b.adjClose ?? b.close }));
