/**
 * Signatures modules expose to EACH OTHER. The named file owns the implementation; others import only from it.
 * Changing a signature here needs the integrator's agreement.
 */
import type { Citation, Provenance } from './common.ts';
import type { AllowanceView, CheckoutRequest, CheckoutSession } from './billing.ts';
import type { CompanyView, FilingSummary, InstrumentRef, MetricPoint, Quote, RedFlag, ScreenRow } from './company.ts';
import type { AskRequest, CopilotEvent } from './copilot.ts';
import type { EntityKind, LineItem, StatementItems } from './metrics.ts';
import type { ScreenQuery } from './screener.ts';

/* ---------- src/server/finance/index.ts (pure: no I/O, no env, no server-only) ---------- */
export interface FinancePeriod { id: string; basis: 'CONSOLIDATED' | 'STANDALONE'; periodType: 'ANNUAL' | 'QUARTER'; periodEnd: string; currency: string; items: StatementItems }
export interface FinanceInput { entityType: EntityKind; annual: FinancePeriod[]; quarterly: FinancePeriod[]; price: { close: number; date: string } | null; shareholding: { periodEnd: string; promoterPct: number | null; promoterPledgedPct: number | null }[] }
export interface ComputedMetric { key: string; periodType: 'ANNUAL' | 'QUARTER'; periodEnd: string; value: number | null; status: 'OK' | 'INSUFFICIENT_DATA' | 'NOT_APPLICABLE'; missing: string[]; formulaVersion: string; inputs: { statementIds: string[]; items: string[] } }
export interface DcfInput { fcf: number; netDebt: number; shares: number; growthPct: number; years: number; terminalGrowthPct: number; discountRatePct: number }
export interface FinanceEngine {
  /** Every metric for every period. Percent metrics are returned as 23.4 for 23.4%. */
  computeMetrics(input: FinanceInput): ComputedMetric[];
  /** Failed accounting identities, e.g. assets != liabilities + equity. Empty = clean. */
  checkIntegrity(items: StatementItems): { rule: string; detail: string }[];
  detectRedFlags(metrics: ComputedMetric[], entityType: EntityKind): RedFlag[];
  dcf(input: DcfInput): { valuePerShare: number; sensitivity: { growthPct: number; discountRatePct: number; valuePerShare: number }[]; formulaVersion: string } | { error: string };
  /** Named calculations the AI may request. Returns null when inputs are missing. */
  calculate(name: string, args: Record<string, number>): { value: number; unit: string; label: string; formulaVersion: string } | null;
  calculations: readonly { name: string; description: string; args: string[] }[];
}

/* ---------- src/server/market/index.ts ---------- */
/** `operatingExpenses` is everything between gross profit and EBIT, after other operating income. */
export type StatementLineKey = LineItem | 'operatingExpenses';
/** One period's figures as reported. Null = not reported. `currency` is the accounts' own and can differ from the share's (Infosys reports in USD). */
export interface StatementLines {
  periodType: 'ANNUAL' | 'QUARTER'; periodEnd: string; fiscalLabel: string; currency: string; values: Record<StatementLineKey, number | null>;
  /** Lines we worked out exactly from two reported ones. */
  derived: StatementLineKey[];
  /** Lines defined differently before this period, so a chart must not join them to the earlier ones. */
  breaks: LineItem[];
  provenance: Provenance;
}
export interface MarketService {
  searchInstruments(q: string, opts?: { country?: 'IN' | 'US'; limit?: number }): Promise<InstrumentRef[]>;
  getInstrument(id: string): Promise<InstrumentRef | null>;
  getQuote(id: string): Promise<Quote | null>;
  getMetrics(id: string, keys?: string[], opts?: { periodType?: 'ANNUAL' | 'QUARTER'; limit?: number }): Promise<MetricPoint[]>;
  /** Newest first, latest corrected version of each period. For charts of the raw accounts, such as sales to profit. */
  getStatementLines(id: string, opts?: { periodType?: 'ANNUAL' | 'QUARTER'; limit?: number }): Promise<StatementLines[]>;
  getRedFlags(id: string): Promise<RedFlag[]>;
  /** Dates from which the accounts include another company. Only a market made for one viewer has it. */
  getMergers?(id: string): Promise<readonly { on: string; name: string }[]>;
  getCompany(id: string): Promise<CompanyView | null>;
  /** `missingData`: companies in the chosen country and sectors that lack a current value for at least one metric in the query. */
  runScreen(query: ScreenQuery): Promise<{ rows: ScreenRow[]; total: number; page: number; missingData: number }>;
  getFxRate(pair: 'USDINR'): Promise<{ rate: number; asOf: string } | null>;
  getBars(id: string, days: number): Promise<{ date: string; open: number; high: number; low: number; close: number; volume: number }[]>;
}

/* ---------- src/server/filings/index.ts ---------- */
export interface Passage { chunkId: string; /** The company the document belongs to. Null for an upload that was not tied to one. */ instrumentId: string | null; filing: FilingSummary; page: number | null; section: string | null; text: string; score: number; licence: string; source: string }
export interface FilingService {
  /** `viewerId` is required so another user's upload can never be returned. */
  /**
   * `allowEmbedding` is required on purpose. Matching by meaning sends the query to an AI provider, so pass true only when
   * the person has consented to AI processing, AI is switched on and the budget allows it. False searches by keyword alone.
   */
  search(input: { query: string; instrumentIds?: string[]; filingIds?: string[]; viewerId: string | null; limit?: number; allowEmbedding: boolean }): Promise<Passage[]>;
  listFilings(instrumentId: string, viewerId: string | null): Promise<FilingSummary[]>;
  getChunks(filingId: string, viewerId: string | null): Promise<Passage[]>;
  ingestUpload(input: { userId: string; instrumentId: string | null; title: string; bytes: Uint8Array; /** The link it was read from. The file itself is then not kept. */ sourceUrl?: string }): Promise<FilingSummary>;
  deleteUpload(userId: string, filingId: string): Promise<void>;
}

/* ---------- src/server/billing/index.ts ---------- */
export interface BillingService {
  getAllowance(userId: string): Promise<AllowanceView>;
  /** Throws ALLOWANCE_EXHAUSTED. Idempotent on runId. Consumes the soonest-expiring grant. */
  debitForRun(input: { userId: string; runId: string; depth: 'quick' | 'deep' }): Promise<void>;
  refundRun(runId: string, reason: string): Promise<void>;
  assertThesisSlot(userId: string): Promise<void>;
  createCheckout(userId: string, request: CheckoutRequest): Promise<CheckoutSession>;
}

/* ---------- src/server/ai/index.ts ---------- */
export interface AiService {
  ask(input: { userId: string; request: AskRequest; signal: AbortSignal; emit: (e: CopilotEvent) => void; /** Asked once an approved plan can start, before anything is stored. Throwing leaves the plan waiting. */ beforeReport?: () => Promise<void> }): Promise<void>;
  /** AI availability for the UI. When not configured the copilot still returns facts and passages (outcome FACTS_ONLY). */
  status(): { configured: boolean; reason: string | null };
}

/* ---------- src/server/thesis/index.ts ---------- */
export interface ThesisService {
  /** Called by the ingestion job after a filing or statement lands. Idempotent per (claim, triggerKey). */
  recheckForInstrument(instrumentId: string, triggerKey: string): Promise<{ checked: number; changed: number }>;
}

/* ---------- src/server/privacy/index.ts ---------- */
export type EvidenceItem = Citation;
