import { z } from 'zod';
import { LINE_ITEMS, type EntityKind, type LineItem } from './metrics.ts';

/**
 * Figures a person takes from their own uploaded annual report. Code finds the statements and copies the printed text of
 * each figure with its place on the page. Nothing is used in a chart, a ratio, an answer or a board before the person
 * confirms, and then only for that person.
 */
export type ReportBasis = 'CONSOLIDATED' | 'STANDALONE';
export type ReportStatement = 'balance' | 'income' | 'cash';
/** A box on a page, in PDF points from the bottom left of the page as it is stored: left, bottom, right, top. */
export interface Place { page: number; box: [number, number, number, number] }
/** `text` is what is printed. `value` is that text as a number, brackets read as minus, before lakh or crore. Null when it is not a readable number. */
export interface ReadCell { text: string; value: number | null; places: Place[] }
export interface ReadRow { id: string; label: string; /** Headings above it, nearest last. */ under: string[]; places: Place[]; /** One for each period of the table. */ cells: (ReadCell | null)[] }
export interface ReadUnit { text: string; factor: number; currency: 'INR' | 'USD' }
export interface ReadPeriod { end: string; restated: boolean }
export interface ReadTable {
  id: string; kind: ReportStatement; basis: ReportBasis; /** False when the page does not say which accounts these are. */ basisStated: boolean;
  title: string; pages: number[]; unit: ReadUnit | null; periods: ReadPeriod[]; rows: ReadRow[];
}
/** Where a line of ours comes from: printed rows, added or taken away. */
export interface LineSource { rowId: string; sign: 1 | -1 }
export type MappedBy = 'RULES' | 'AI' | 'PERSON';
export interface LineMapping { item: LineItem; sources: LineSource[]; by: MappedBy }
export interface ReadReport { entityType: EntityKind; tables: ReadTable[]; mapping: Record<ReportBasis, LineMapping[]>; notes: string[]; /** The number printed on a page, by its place in the file: "221", or "366-367" for a sheet with two. Only where it can be read. */ printed?: Record<string, string> }

export const UNIT_FACTORS = { rupees: 1, thousand: 1e3, lakh: 1e5, million: 1e6, crore: 1e7, billion: 1e9 } as const;
export type UnitName = keyof typeof UNIT_FACTORS;
export const lineItemSchema = z.enum(LINE_ITEMS);
const rowId = z.string().regex(/^t\d{1,2}r\d{1,3}$/);
const basis = z.enum(['CONSOLIDATED', 'STANDALONE']);
/** Everything the person changed. Sent whole, so the same request twice ends in the same state. */
export const reportEditsSchema = z.strictObject({
  entityType: z.enum(['GENERAL', 'BANK', 'NBFC']).optional(),
  /** Unit of a table, by table id. */
  units: z.record(z.string().regex(/^t\d{1,2}$/), z.enum(Object.keys(UNIT_FACTORS) as [UnitName, ...UnitName[]])).default({}),
  /** What a figure should read, by row id and number of the period: "t1r4:0". */
  cells: z.record(z.string().regex(/^t\d{1,2}r\d{1,3}:\d$/), z.string().trim().min(1).max(30)).default({}),
  /** Another row for a line of ours. */
  rows: z.array(z.strictObject({ basis, item: lineItemSchema, rowId })).max(80).default([]),
  /** Lines of ours that are not to be used. */
  leftOut: z.array(z.strictObject({ basis, item: lineItemSchema })).max(80).default([]),
});
export type ReportEdits = z.infer<typeof reportEditsSchema>;
export const saveEditsSchema = z.strictObject({ revision: z.number().int().min(0), edits: reportEditsSchema });
/** `failedChecks` repeats how many checks failed on screen, so nobody confirms past a warning they were not shown. */
export const confirmReportSchema = z.strictObject({ revision: z.number().int().min(0), failedChecks: z.number().int().min(0) });
export const startReportSchema = z.strictObject({ instrumentId: z.string().min(1).max(40).optional() });

export interface ReportCheck { label: string; status: 'PASSED' | 'FAILED'; detail: string | null; /** Rows to look at. */ rowIds: string[] }
export interface FigurePart extends LineSource { label: string; /** Where the label stands. */ places: Place[]; cells: { text: string | null; places: Place[]; /** The person changed it. */ typed: boolean; /** Number of the period in the table the row stands in, for a correction. Null when that table does not have the year. */ column: number | null }[] }
export interface FigureLine { item: LineItem; label: string; plain: string; by: MappedBy; leftOut: boolean; parts: FigurePart[]; /** In full units, one for each period. */ values: (number | null)[]; perShare: boolean }
export interface ReportBasisView { basis: ReportBasis; basisStated: boolean; periods: (ReadPeriod & { label: string })[]; currency: 'INR' | 'USD'; lines: FigureLine[]; checks: ReportCheck[]; /** What we looked for and did not find. */ missing: { item: LineItem; label: string }[] }
export type ReportStatus = 'NONE' | 'READING' | 'REVIEW' | 'CONFIRMED' | 'FAILED';
export interface ReportFiguresView {
  filingId: string; title: string; company: { id: string; name: string; /** We hold its accounts from a public or licensed source, which then come first. */ covered: boolean } | null;
  status: ReportStatus; error: string | null; revision: number; /** The revision in use on boards. */ inUse: number | null;
  entityType: EntityKind; notes: string[]; accounts: ReportBasisView[];
  tables: { id: string; kind: ReportStatement; basis: ReportBasis; title: string; pages: number[]; unit: ReadUnit | null; unitName: UnitName | null }[];
  /** The number printed on a page, by its place in the file. Empty when it cannot be read. */ printed: Record<string, string>;
  /** Printed rows that are not used for anything. */
  spare: { rowId: string; basis: ReportBasis; kind: ReportStatement; label: string; texts: (string | null)[]; places: Place[] }[];
  edits: ReportEdits;
}
