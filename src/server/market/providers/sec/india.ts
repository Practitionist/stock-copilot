import type { EntityType } from '../../../../generated/prisma/enums.ts';

/**
 * Indian companies that also file yearly accounts with the SEC (form 20-F), matched by hand to their Indian listing.
 * A row is added only after its figures were compared with the filed report. Never matched by name or guessed.
 *
 * Left out on purpose: ICICI Bank (CIK 1103838). It files a 20-F, but the SEC offers no structured figures for it.
 * `usListing` is the US-traded unit of the same company. Its figures live on the Indian listing only.
 */
export interface Merger { /** The day the accounts started to include the other company. */ on: string; /** Follows "since": "the merger with X in July 2023". */ name: string }
export interface IndianFiler {
  instrumentId: string; usListing: string; cik: string; accounting: 'IFRS' | 'US GAAP';
  entityType: EntityType; sector: string; industry: string;
  /** Facts a reader needs before comparing years. Shown as they are. */
  notes: readonly string[];
  /** Growth is not measured across these. */
  mergers?: readonly Merger[];
}

export const INDIAN_FILERS: readonly IndianFiler[] = [
  { instrumentId: 'NSE:INFY', usListing: 'NYSE:INFY', cik: '0001067491', accounting: 'IFRS', entityType: 'GENERAL', sector: 'Technology', industry: 'IT services', notes: [] },
  { instrumentId: 'NSE:WIPRO', usListing: 'NYSE:WIT', cik: '0001123799', accounting: 'IFRS', entityType: 'GENERAL', sector: 'Technology', industry: 'IT services', notes: [] },
  { instrumentId: 'NSE:DRREDDY', usListing: 'NYSE:RDY', cik: '0001135951', accounting: 'IFRS', entityType: 'GENERAL', sector: 'Health care', industry: 'Pharmaceuticals', notes: [] },
  {
    instrumentId: 'NSE:HDFCBANK', usListing: 'NYSE:HDB', cik: '0001144967', accounting: 'US GAAP', entityType: 'BANK', sector: 'Financials', industry: 'Private sector bank',
    notes: ['HDFC Ltd, the home loan company, merged into HDFC Bank in July 2023. Growth in the year to March 2024 includes the merged business, so it is not like for like. Ratios for that year that average the opening and closing balance are affected too.'],
    mergers: [{ on: '2023-07-01', name: 'the merger with HDFC Ltd in July 2023' }],
  },
];

const byInstrument = new Map(INDIAN_FILERS.map((f) => [f.instrumentId, f]));
const byUsListing = new Map(INDIAN_FILERS.map((f) => [f.usListing, f]));
export const indianFiler = (instrumentId: string): IndianFiler | null => byInstrument.get(instrumentId) ?? null;
export const mergersOf = (instrumentId: string): readonly Merger[] => indianFiler(instrumentId)?.mergers ?? [];
/** For the US-traded unit of a company whose figures we keep on its Indian listing. */
export const filerOfUsListing = (instrumentId: string): IndianFiler | null => byUsListing.get(instrumentId) ?? null;

/** Search puts these below the Indian listing, which has the figures. */
export const US_LISTINGS: readonly string[] = INDIAN_FILERS.map((f) => f.usListing);

const SOURCE = 'Annual report filed in the US (Form 20-F)';
export const indianFilerSource = (f: IndianFiler) => `${SOURCE}, ${f.accounting} accounts`;
export const isIndianFilerSource = (source: string) => source.startsWith(SOURCE);
/** One US-traded unit (ADS) can stand for several Indian shares (three for HDFC Bank), so per-share amounts would mislead. */
export const PER_SHARE_REASON = 'The figures come from a report filed in the US, where one traded unit can stand for a different number of shares than in India. Measures that need a share count are not shown.';

export function indianFilerGaps(f: IndianFiler): string[] {
  return [
    `Figures come from the annual report filed in the US (Form 20-F), prepared under ${f.accounting}. They can differ from the accounts published in India. They are yearly only.`,
    PER_SHARE_REASON,
    ...f.notes,
  ];
}
