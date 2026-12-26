import type { Provenance } from './common.ts';
import type { LineItem, MetricDefinition } from './metrics.ts';

export interface InstrumentRef { id: string; exchange: string; symbol: string; name: string; country: 'IN' | 'US'; currency: 'INR' | 'USD'; entityType: 'GENERAL' | 'BANK' | 'NBFC' | 'INSURER'; sector: string | null; coverage: boolean }

/** Null value ALWAYS comes with a reason; the UI shows "Not available" plus that reason. */
/** `currency`: the accounts' own currency for amounts, null for every other unit. It can differ from the share's (Infosys reports in USD), so always format with this one. */
export interface MetricPoint { key: string; periodType: 'ANNUAL' | 'QUARTER'; periodEnd: string; value: number | null; currency: string | null; status: 'OK' | 'INSUFFICIENT_DATA' | 'NOT_APPLICABLE'; reason: string | null; formulaVersion: string; provenance: Provenance | null; /** Why it cannot be compared with the years before it, in plain words: a merger, a restatement, or a jump to look into. */ caution?: string; /** Every break known in the years of its lines, for a comparison over more of them. */ breaks?: { end: string; text: string; items: LineItem[] | null; partYear: boolean }[]; /** Set when the company printed this figure itself and we did not work it out. */ stated?: StatedNote }
/** A figure as the company printed it. `label` is its own wording. `measuredBy` says how it is worked out, when the report tells or when that differs between companies. */
export interface StatedNote { label: string; /** Whose rules and which part of the group, in a sentence. */ basis: string; measuredBy: string | null; /** What the company quotes elsewhere for the same year, measured another way. */ also: number | null; /** Its page in the same report, when it is another one. */ alsoPage?: number; /** The report and page of `also`. */ alsoFrom?: { source: string; sourceUrl: string }; /** Why it cannot be put in order with the others: it is measured another way. */ unlike?: string }
export interface MetricSeries { definition: MetricDefinition; latest: MetricPoint | null; history: MetricPoint[] }
export interface Quote { price: number; currency: string; changePct: number | null; priceType: 'EOD' | 'DELAYED'; provenance: Provenance }
export interface RedFlag { id: string; severity: 'INFO' | 'WATCH' | 'SERIOUS'; title: string; explanation: string; metricKeys: string[]; periodEnd: string }
export interface FilingSummary { id: string; type: string; form: string | null; title: string; periodEnd: string | null; filedAt: string | null; sourceUrl: string | null; status: string; isUpload: boolean; /** Of an upload whose company is not in our list. */ companyName?: string | null }
export interface CompanyEvent { id: string; type: string; title: string; date: string; provenance: Provenance }
export interface GuidanceView { id: string; topic: string; quote: string; targetPeriod: string | null; status: 'OPEN' | 'MET' | 'MISSED' | 'DROPPED' | 'UNVERIFIABLE'; explanation: string | null; filing: FilingSummary }
export interface CompanyView {
  instrument: InstrumentRef; about: { text: string; provenance: Provenance } | null; quote: Quote | null; quoteUnavailableReason: string | null;
  metrics: MetricSeries[]; redFlags: RedFlag[]; filings: FilingSummary[]; events: CompanyEvent[]; guidance: GuidanceView[]; peers: InstrumentRef[]; dataGaps: string[];
}
export interface ScreenRow { instrument: InstrumentRef; values: Record<string, number | null>; /** Why a value is null, when it is more than "not reported". */ reasons?: Record<string, string> }
