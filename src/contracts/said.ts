import { z } from 'zod';

/** What a company said would happen, set against what it reported later. Both from its own documents. */
export type SaidResult = 'WITHIN' | 'ABOVE' | 'BELOW';
/** Provisional, until the owner confirms them. This is the only place where a result is put in words. No verdicts: these say where a figure lies. */
export const RESULT_LABELS: Record<SaidResult, string> = { WITHIN: 'Within the range', ABOVE: 'Above the range', BELOW: 'Below the range' };

/** Opens the line of an answer that holds both figures. */
export const BOTH_FIGURES = 'Said: ';

export const SAID_REASONS = {
  NOT_OVER: 'The period is not over yet.',
  NO_DOCUMENT: 'None of your documents reports this period. Add its results or its call.',
  NO_DATE: 'No date was given, so there is no point at which to compare.',
  NOT_REPORTED: 'We found no later figure for this in your documents. That does not mean the company did not give one.',
  OTHER_BASIS: 'The later figure is on another basis, so the two cannot be set against each other.',
  EXCHANGE: 'The range was set at the exchange rates of its day and the later amount is at others, so the two cannot be set against each other. A range in per cent can.',
  LEAVES_OUT: 'The company said its range leaves something out. The later figure may hold it, so the two cannot be set against each other.',
  BASIS_UNCLEAR: 'The later document does not say clearly on which basis its figure is. The results release of that period often does.',
  OTHER_PART: 'One figure is for a part of the company and the other is not, or for another part.',
  TWO_FIGURES: 'The later document gives more than one figure for this.',
  ONE_FIGURE: 'A single figure was named, not a range, so we show both without a result.',
  ROUNDING: 'The two are so close that only rounding separates them.',
  FLAT: 'The later document says “flat” and gives no figure.',
  UNCLEAR: 'It is not clear enough what exactly this figure is for.',
  DIRECTION: 'No figure was named. Here is what was said later on the same subject.',
  EVENT: 'An event, not a figure. Here is where it comes up again. Read it to see what happened.',
  EVENT_SILENT: 'The date has passed and we found nothing about it in your later documents. That does not tell you whether it happened.',
} as const;
export type SaidReason = keyof typeof SAID_REASONS;

const quoteSchema = z.object({ filingId: z.string(), title: z.string(), /** The link it was read from. */ sourceUrl: z.string().nullable(), page: z.number().nullable(), who: z.string().nullable(), /** When it was said or published. */ date: z.string().nullable(), quote: z.string() });
export type SaidQuote = z.infer<typeof quoteSchema>;
export interface SaidTarget extends SaidQuote { /** "-2% to 0%" */ range: string | null; result: SaidResult | null }
export interface SaidRow {
  /** For finding the rows a question is about. */
  measure: string | null;
  /** "IT services revenue growth on the quarter before, in constant currency" */
  subject: string;
  kind: 'FIGURE' | 'DIRECTION' | 'EVENT';
  /** The last day of the period it is about. */
  due: string | null;
  /** The first one, then each change of it. */
  targets: SaidTarget[];
  /** What the company reported for that very period. `also` holds a second sentence that was needed to be sure what the figure is. */
  reported: (SaidQuote & { figure: string; also: SaidQuote | null }) | null;
  /** Later words on the same subject, where no figure settles it, and what they said about the guidance itself. */
  later: SaidQuote[];
  reason: SaidReason | null;
}
export interface SaidView { company: string; documents: { id: string; title: string; periodEnd: string | null }[]; rows: SaidRow[] }

/** Kept with each document: what in it looks ahead and what it reports. Read by rules, once. */
export const SAID_VERSION = 1;
const due = z.object({ kind: z.enum(['NEXT_QUARTER', 'QUARTER', 'YEAR', 'THIS_YEAR', 'NEXT_YEAR', 'DATE', 'NONE']), quarter: z.number().optional(), year: z.number().optional(), date: z.string().optional() });
export type Due = z.infer<typeof due>;
const about = z.object({
  measure: z.string(), /** "it services". Empty: the company as a whole, or not said. Null: could not be read. */ part: z.string().nullable(),
  /** GROWTH on the quarter or the year before, or LEVEL. */ on: z.enum(['LEVEL', 'QUARTER', 'YEAR', 'UNKNOWN']),
  basis: z.string(), /** The basis stands in the same sentence, but beside another figure. */ basisUnsure: z.boolean(),
});
export type About = z.infer<typeof about>;
const place = z.object({ page: z.number().nullable(), who: z.string().nullable(), quote: z.string() });
export const saidSchema = z.object({
  v: z.literal(SAID_VERSION),
  targets: z.array(place.extend({ about, due, /** Null end: open. Values in per cent or whole units. */ low: z.number().nullable(), high: z.number().nullable(), single: z.boolean(), step: z.number(), unit: z.string(), text: z.string() })),
  reported: z.array(place.extend({ about, period: z.enum(['QUARTER', 'YEAR']), /** Named in the sentence, so that an earlier one is not taken for this one. */ quarter: z.number().nullable(), year: z.number().nullable(), value: z.number().nullable(), step: z.number(), unit: z.string(), text: z.string() })),
  directions: z.array(place.extend({ measure: z.string() })),
  events: z.array(place.extend({ due, words: z.array(z.string()) })),
  remarks: z.array(place), /** "Our guidance does not include the acquisition." */ leavesOut: z.array(place),
});
export type SaidIn = z.infer<typeof saidSchema>;
