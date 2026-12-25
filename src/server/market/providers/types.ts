import type { DataLicence, EntityType, PeriodType, StatementBasis } from '@/generated/prisma/enums';
import type { LineItem, StatementItems } from '@/contracts';

/** The instrument fields a provider may use to look a company up. */
export interface ProviderInstrument { id: string; exchange: string; symbol: string; country: string; currency: string; isin: string | null; cik: string | null }

export interface ProviderProfile { name: string | null; entityType: EntityType | null; sector: string | null; industry: string | null; about: string | null; aboutSource: string | null }

/**
 * Stored with the line items. `breaks`: items reported under another definition in earlier periods, so nothing may
 * compare across this point. `redefined`: items that differ from the version before only for that reason.
 */
export type DefinitionNote = { breaks: LineItem[]; redefined: LineItem[] };

export interface ProviderStatement {
  basis: StatementBasis; periodType: PeriodType; periodEnd: string; fiscalLabel: string; currency: string; items: StatementItems & { definition?: DefinitionNote };
  /** Shown to users as the source of every number, so derived periods must say so here. */
  source: string;
  sourceUrl: string | null; filedAt: string | null;
  /** Id of the filing the figures were taken from (SEC accession number). */
  filingRef: string | null;
}
export interface ProviderFiling { externalId: string; type: string; form: string | null; title: string; periodEnd: string | null; filedAt: string | null; sourceUrl: string; hasDocument: boolean }
export interface ProviderBar { date: string; open: number; high: number; low: number; close: number; adjClose: number; volume: number }
export interface ProviderShareholding { periodEnd: string; promoterPct: number | null; promoterPledgedPct: number | null; fiiPct: number | null; diiPct: number | null; publicPct: number | null; sourceUrl: string | null }
export interface ProviderEvent { type: string; title: string; date: string; sourceUrl: string | null }

/** Oldest version first: a later entry for the same period is a restatement of the earlier one. */
export interface StatementBundle { statements: ProviderStatement[]; filings: ProviderFiling[]; /** Accounts from any other source step down, all years of them: two sets of accounting rules must not stand in one line. */ replacesOthers?: boolean }

export interface CapabilityMap {
  profile: (i: ProviderInstrument) => Promise<ProviderProfile | null>;
  statements: (i: ProviderInstrument) => Promise<StatementBundle>;
  filings: (i: ProviderInstrument) => Promise<ProviderFiling[]>;
  events: (i: ProviderInstrument) => Promise<ProviderEvent[]>;
  shareholding: (i: ProviderInstrument) => Promise<ProviderShareholding[]>;
  bars: (i: ProviderInstrument, from: string, to: string) => Promise<ProviderBar[]>;
}
export type Capability = keyof CapabilityMap;

export interface MarketDataProvider {
  /** Stored in `source` columns. */
  id: string;
  label: string;
  licence: DataLicence;
  /** Null when ready, otherwise why it cannot run (missing configuration). */
  notReadyReason(): string | null;
  covers(instrument: ProviderInstrument): boolean;
  capabilities: Partial<CapabilityMap>;
}

const ITEM_NAMES: Partial<Record<LineItem, string>> = {
  costOfRevenue: 'cost of revenue', sga: 'selling and administrative expense', ebit: 'operating profit', ebitda: 'operating profit before depreciation', interestExpense: 'interest expense', taxExpense: 'tax', pretaxIncome: 'profit before tax',
  netIncome: 'net profit', eps: 'earnings per share', operatingCashFlow: 'cash from operations', capex: 'capital expenditure', ppeNet: 'fixed assets', securities: 'long-term investments', totalDebt: 'total debt', longTermDebt: 'long-term debt',
  shareholdersEquity: 'shareholders’ equity', sharesOutstanding: 'share count', grossAdvances: 'gross loans', netAdvances: 'net loans', provisions: 'loan loss provisions', grossNpaAmount: 'gross bad loans', netNpaAmount: 'net bad loans', casaDeposits: 'current and savings deposits',
};
/** Plain words for a line item: "retainedEarnings" becomes "retained earnings". */
export const itemName = (item: LineItem): string => ITEM_NAMES[item] ?? item.replace(/[A-Z]/g, (c) => ` ${c.toLowerCase()}`);
/** The same for what a measure says it lacks: "prior.longTermDebt" becomes "long-term debt a year earlier". Other words stay. */
export const missingName = (name: string): string => {
  const [, before, item] = /^(prior\.)?([a-z]+(?:[A-Z][a-z]*)*)$/.exec(name) ?? [];
  return item ? `${itemName(item as LineItem)}${before ? ' a year earlier' : ''}` : name;
};
