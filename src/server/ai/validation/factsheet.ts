/**
 * A fact sheet is the only numeric material the LLM narrator may use
 * (ADR-0006). Every fact carries its provenance so the UI can show source and
 * as-of next to any number, and the grounding validator can check citations.
 */
export type FactUnit =
  | 'percent' // value 23.4 means 23.4%
  | 'fraction' // value 0.234 means 23.4% (e.g. ROCE straight from ratios.ts); may be written as 23.4% or 0.234
  | 'points' // a change between two percentages: 1.8 means 1.8 percentage points
  | 'ratio' // dimensionless multiple, e.g. P/E 41.2 or D/E 0.35; written as 41.2, 41.2x or 41.2 times, never as a %
  | 'currency' // absolute amount in `currency`
  | 'count'
  | 'score'
  | 'date';

export interface Fact {
  id: string; // e.g. "f12"; unique within the sheet
  label: string; // e.g. "ROCE FY2025"
  value: number | null; // null = not available (must be stated, never estimated)
  unit: FactUnit;
  currency?: 'INR' | 'USD'; // for unit 'currency'; when set, a currency-marked number must use the same currency
  source: string; // e.g. "sec-edgar:10-K 2025" or "computed:beneish-8var@1"
  asOf: string; // ISO date
  inputs?: string[]; // ids of facts this one was computed from
  // What the value is about. Used to check that prose attaches it to the right thing; absent = not checked.
  metricKeys?: string[]; // one for a reported metric; for a calculation, the metrics it was computed from
  unlike?: string | null; // measured another way than the others: it stands beside an order and has no place in it
  derived?: boolean; // the result of a calculation, so it may be a change rather than a level
  periodEnd?: string | null;
  periodType?: 'ANNUAL' | 'QUARTER';
  company?: { id: string; name: string; country: 'IN' | 'US' };
}

export interface FactSheet {
  instrument: { exchange: string; symbol: string; name: string };
  generatedAt: string;
  facts: Fact[];
}

export function indexFacts(sheet: FactSheet): Map<string, Fact> {
  const map = new Map<string, Fact>();
  for (const fact of sheet.facts) {
    if (map.has(fact.id)) throw new Error(`Duplicate fact id ${fact.id}`);
    map.set(fact.id, fact);
  }
  return map;
}
