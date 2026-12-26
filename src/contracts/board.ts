import { z } from 'zod';
import { citationSchema, type Citation, type Provenance } from './common.ts';
import type { InstrumentRef, MetricPoint, MetricSeries, RedFlag, ScreenRow } from './company.ts';
import type { MetricUnit } from './metrics.ts';
import { scenarioFields, type ScenarioData } from './scenario.ts';
import { screenQuerySchema } from './screener.ts';
import type { StatementLineKey, StatementLines } from './services.ts';

/**
 * A board is what the person and the copilot look at together. It stores what to show, never the figures: a block says
 * "operating margin, these companies", and the server fills it from the database every time it is opened. So neither the
 * model nor a browser can put a number on a chart.
 *
 * How a screen uses this:
 *  1. GET /api/boards/[id] gives a ResolvedBoard. Draw `blocks` in order; `block.type` says which `data` it carries.
 *  2. To change something, POST BoardOperationInput[] to /api/boards/[id]/operations with the `version` on screen. The
 *     reply is the new ResolvedBoard. 409 CONFLICT means someone else changed it first: load it again.
 *     `applyOperations` in src/lib/board/reduce.ts is the same rule the server uses, for showing a change at once.
 *  3. While the copilot answers, `board` events arrive. Each names a new `version`: load the board again. The same event
 *     can arrive twice after a reconnect, so ignore a version already loaded.
 */
export const BOARD_LIMITS = {
  companies: 10, blocks: 16, title: 80, tiles: 10, chartMetrics: 4, /** Of several measures. One measure may have a line for every company. */ chartSeries: 6, compareMetrics: 12, passages: 4, noteChars: 1200, noteCitations: 12,
  minPeriods: 2, maxYears: 20, maxQuarters: 20, operations: 20, screenRows: 25,
  /** Boards one person can keep, on any plan. */
  perPerson: 200,
  /** Undo reaches back this many versions. */
  versions: 200,
} as const;
const L = BOARD_LIMITS;

const companyId = z.string().min(1).max(40);
/** Any text is let through here so that `applyOperations` can answer in plain words when a measure does not exist. */
const metricKeys = (max: number) => z.array(z.string().min(1).max(40)).min(1).max(max);
export const blockIdSchema = z.string().regex(/^b\d{1,6}$/);

export const boardSpanSchema = z.strictObject({ periodType: z.enum(['ANNUAL', 'QUARTER']), count: z.number().int().min(L.minPeriods).max(Math.max(L.maxYears, L.maxQuarters)) });
export type BoardSpan = z.infer<typeof boardSpanSchema>;

/** Shared with the copilot's tool, which adds its own way to write notes and quotes. */
export const headingField = { /** Replaces the heading we would write. */ title: z.string().trim().min(1).max(L.title).optional() };
/** Leave `companyIds` out to follow the board: when a company joins or leaves the board, the block changes with it. */
const several = { ...headingField, companyIds: z.array(companyId).min(1).max(L.companies).optional() };
const single = { ...headingField, companyId };

/** The year a financial year ends in. */
const chartYear = z.number().int().min(1990).max(2100);
/** Blocks that are a request and nothing else, so anyone may send them as they are. */
export const requestBlocks = [
  /** Latest full-year figure of each measure for each company, with its history for a small line. */
  z.strictObject({ type: z.literal('tiles'), ...several, metricKeys: metricKeys(L.tiles) }),
  /**
   * One line or set of bars for each measure and company. `combo` is one company and two measures: bars, then a line.
   * `rank` is one measure in the newest full year all of them have, the companies in order. With `since` it is how far each
   * moved from that year to the newest one, or to `until`. `until` alone is the order in that year. `focus` is the company it is about.
   */
  z.strictObject({ type: z.literal('chart'), ...several, kind: z.enum(['line', 'bars', 'combo', 'rank']), metricKeys: metricKeys(L.chartMetrics), focus: companyId.optional(), since: chartYear.optional(), until: chartYear.optional() }),
  /** A table. `latest` puts companies side by side with bars; `span` shows every period of the board. */
  z.strictObject({ type: z.literal('compare'), ...several, over: z.enum(['latest', 'span']), metricKeys: metricKeys(L.compareMetrics) }),
  z.strictObject({ type: z.literal('statements'), ...single, statement: z.enum(['income', 'balance', 'cash']) }),
  z.strictObject({ type: z.literal('screen'), ...headingField, query: screenQuerySchema.omit({ page: true, pageSize: true }), limit: z.number().int().min(5).max(L.screenRows), view: z.enum(['list', 'heatmap', 'scatter']) }),
  /** Sales, step by step, down to profit, for the newest period. */
  z.strictObject({ type: z.literal('moneyFlow'), ...single }),
  z.strictObject({ type: z.literal('redFlags'), ...several }),
  /** TradingView's own chart. The browser draws it; we hold and send no price. */
  z.strictObject({ type: z.literal('price'), ...single }),
  /** A what-if: how many years ahead, and only the assumptions the person changed. The server does the arithmetic. */
  z.strictObject({ type: z.literal('scenario'), ...single, ...scenarioFields }),
] as const;

/** Words of a filing by position, never the words themselves, so deleting the document removes them from every board. */
export const boardPassageSchema = z.strictObject({ chunkId: z.string().min(1).max(80), from: z.number().int().min(0), to: z.number().int().min(1), /** Length of the text the positions belong to. */ of: z.number().int().min(1) });
export type BoardPassage = z.infer<typeof boardPassageSchema>;
const storedQuotes = z.strictObject({ type: z.literal('quotes'), ...headingField, passages: z.array(boardPassageSchema).min(1).max(L.passages) });
export const noteText = z.string().trim().min(1).max(L.noteChars);
/** COPILOT notes passed the same check as an answer. PERSON notes are the reader's own words and are not checked. */
const storedNote = z.strictObject({ type: z.literal('note'), ...headingField, text: noteText, by: z.enum(['COPILOT', 'PERSON']), citations: z.array(citationSchema).max(L.noteCitations), /** When it was written. Set by the server. */ at: z.iso.datetime().optional() });

export const blockContentSchema = z.discriminatedUnion('type', [...requestBlocks, storedQuotes, storedNote]);
/** What a block shows, without its id. */
export type BlockContent = z.infer<typeof blockContentSchema>;
export type BlockType = BlockContent['type'];
export type BoardBlock = BlockContent & { id: string };

/** What a person's browser may send. Notes arrive as plain text, quotes as the sources of one of their own answers. */
export const blockInputSchema = z.union([
  z.discriminatedUnion('type', [...requestBlocks, z.strictObject({ type: z.literal('note'), ...headingField, text: noteText })]),
  z.strictObject({ type: z.literal('quotes'), ...headingField, runId: z.string().max(64), citationIds: z.array(z.string().max(8)).min(1).max(L.passages) }),
  storedQuotes,
]);
export type BlockInput = z.infer<typeof blockInputSchema>;

/** `position` counts from 0. Left out, a new block goes last. */
const position = z.number().int().min(0).max(L.blocks);
/** Every change a board knows, around whatever kind of block the caller may send. */
export const operationsWith = <B extends z.ZodType>(block: B) => z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('setTitle'), title: z.string().trim().min(1).max(L.title) }),
  /** The whole list, in order. Blocks about a company that leaves go with it. */
  z.strictObject({ op: z.literal('setCompanies'), companyIds: z.array(companyId).max(L.companies) }),
  z.strictObject({ op: z.literal('setSpan'), span: boardSpanSchema }),
  /** `blockId` is chosen by the reducer and is filled in on what comes back. */
  z.strictObject({ op: z.literal('addBlock'), blockId: blockIdSchema.optional(), position: position.optional(), block }),
  /** Replaces the whole content, and may change the type: "make it a table". The id and place stay. */
  z.strictObject({ op: z.literal('updateBlock'), blockId: blockIdSchema, block }),
  z.strictObject({ op: z.literal('moveBlock'), blockId: blockIdSchema, position }),
  z.strictObject({ op: z.literal('removeBlock'), blockId: blockIdSchema }),
]);
export const boardOperationSchema = operationsWith(blockContentSchema);
export type BoardOperation = z.infer<typeof boardOperationSchema>;
export const boardOperationInputSchema = operationsWith(blockInputSchema);
export type BoardOperationInput = z.infer<typeof boardOperationInputSchema>;

export const boardSchema = z.object({
  title: z.string(), companyIds: z.array(z.string()).max(L.companies), span: boardSpanSchema,
  blocks: z.array(z.custom<BoardBlock>((raw) => {
    const { id, ...content } = (raw ?? {}) as { id?: unknown };
    return blockIdSchema.safeParse(id).success && blockContentSchema.safeParse(content).success;
  }, 'This block is not valid')).max(L.blocks),
  /** Number of the next new block. Ids are not used twice, so a block keeps its identity on screen. */
  nextBlock: z.number().int().min(1),
});
/** The request itself. Pass it to `applyOperations`. */
export type Board = z.infer<typeof boardSchema>;

/** A company on a board. `accountsCurrency` is what its accounts are in, which can differ from the share's: Infosys reports in dollars. */
export interface BoardCompany extends InstrumentRef { /** "Infosys" for "Infosys Limited". */ short: string; accountsCurrency: string | null }

/* ---------- what the server sends back ---------- */
export interface BoardPeriod { label: string; short: string }
/** Fits `Series` of src/components/charts/types.ts, so it can be handed to LineArea, BarSeries and Combo as it is. */
export interface BoardSeries {
  id: string; name: string; companyId: string; metricKey: string; unit: MetricUnit; currency: 'INR' | 'USD' | null; color: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  /** Oldest first, one per period. A null always has a reason at the same place. */
  values: (number | null)[]; reasons: (string | null)[];
  /** The real last day of the period behind each value. Companies whose years end in different months share a column. */
  ends: (string | null)[];
  source: Provenance | null;
  /** Percentage points from the first value to the last, on a `rank` chart of changes. */ change?: number;
  /** The report behind each value, with its page. */ sources?: (Provenance | null)[];
  /** On a `rank` chart: why this one stands after the order and not in it. */ apart?: string;
  /** Where the first value of such a chart comes from. `source` is that of the last. */ earlier?: Provenance | null;
}
export interface ChartData { kind: 'line' | 'bars' | 'combo' | 'rank'; /** The company it is about, when that company is on it. */ focus: string | null; /** Of the measure of a `rank` chart, whose series come best first. */ higherIsBetter: boolean | null; unit: MetricUnit; /** Unit of the line in a combo. */ lineUnit: MetricUnit | null; currency: 'INR' | 'USD' | null; periods: BoardPeriod[]; series: BoardSeries[] }
export interface TilesData { tiles: { companyId: string; /** Label, unit, latest full year and history, newest first. */ series: MetricSeries; reason: string | null }[] }
export interface CompareCell { companyId: string; point: MetricPoint | null; reason: string | null; /** What makes this figure unlike the others beside it. */ note?: string; /** Bar length, 0 to 100, against the largest in the row. Null when the row cannot share one scale. */ share: number | null }
export type CompareData =
  | { over: 'latest'; rows: { metricKey: string; label: string; plain: string; unit: MetricUnit; higherIsBetter: boolean | null; cells: CompareCell[] }[] }
  | { over: 'span'; periods: BoardPeriod[]; series: BoardSeries[] };
/** Rows no report names on its own, each exactly the difference between lines that are reported. `rowValue` works them out. */
export type StatementGapKey = 'freeCashFlow' | 'otherIncome' | 'otherOwners' | 'bankOtherIncome' | 'bankOtherCosts';
/** `lines` newest first. `rows` and `lines` fit the statement table of the company page. */
export interface StatementsData { statement: 'income' | 'balance' | 'cash'; title: string; rows: readonly { key: StatementLineKey | StatementGapKey; label: string; total?: boolean }[]; lines: StatementLines[] }
export interface ScreenData { rows: ScreenRow[]; total: number; missingData: number; columns: string[] }
/** Pass `line.values` to `buildFlow(flowInput(...))`. */
export interface MoneyFlowData { line: StatementLines }
export interface RedFlagsData { companies: { companyId: string; flags: RedFlag[] }[] }
export interface QuotesData { quotes: Extract<Citation, { type: 'passage' }>[] }
export interface NoteData { text: string; by: 'COPILOT' | 'PERSON'; citations: Citation[]; /** When it was written. Null for notes from before this was kept. */ at: string | null }

interface Resolved<T extends BlockType, D> {
  id: string; type: T; request: Extract<BoardBlock, { type: T }>;
  /** The block's own title, or one written by code. */
  heading: string;
  /** Companies the block is about, in board order. */
  companyIds: string[];
  /** Null when there is nothing to show; `reason` then says why. */
  data: D | null; reason: string | null;
  /** Things to say under the block: currencies, year ends, companies left out. */
  notes: string[];
  /** Why some of these figures cannot be compared with others here. Always said in the block, never only once for the board. */
  cautions?: string[];
}
export type ResolvedBlock =
  | Resolved<'tiles', TilesData> | Resolved<'chart', ChartData> | Resolved<'compare', CompareData> | Resolved<'statements', StatementsData> | Resolved<'screen', ScreenData> | Resolved<'moneyFlow', MoneyFlowData>
  | Resolved<'redFlags', RedFlagsData> | Resolved<'quotes', QuotesData> | Resolved<'note', NoteData> | Resolved<'price', { instrument: InstrumentRef }> | Resolved<'scenario', ScenarioData>;

export interface ResolvedBoard {
  id: string; conversationId: string; title: string;
  /** Send this back with every change. Numbers are never reused, but undo goes to a lower one. */
  version: number; canUndo: boolean; canRedo: boolean; updatedAt: string;
  board: Board; companies: BoardCompany[]; blocks: ResolvedBlock[];
}
export interface BoardSummary { id: string; conversationId: string; title: string; companyIds: string[]; blockCount: number; version: number; updatedAt: string }

/* ---------- requests ---------- */
/** Without a conversation a new, empty one is opened for the board. A conversation has at most one board: 409 names it in `details.boardId`. */
export const createBoardSchema = z.strictObject({ conversationId: z.string().max(64).optional(), title: z.string().trim().min(1).max(L.title).optional(), companyIds: z.array(companyId).max(L.companies).default([]) });
/** `idempotencyKey` makes a repeat after a lost reply safe: the change is made once. */
export const changeBoardSchema = z.strictObject({ expectedVersion: z.number().int().min(1), idempotencyKey: z.uuid().optional(), operations: z.array(boardOperationInputSchema).min(1).max(L.operations) });
export type ChangeBoard = z.infer<typeof changeBoardSchema>;
/** For undo and redo. */
export const stepBoardSchema = z.strictObject({ expectedVersion: z.number().int().min(1) });
export const renameBoardSchema = z.strictObject({ title: z.string().trim().min(1).max(L.title) });

/** On the copilot's event stream. `operations` turn version `from` into `version`. */
export const boardEventSchema = z.object({ type: z.literal('board'), boardId: z.string(), from: z.number().int(), version: z.number().int(), operations: z.array(boardOperationSchema), /** One plain line for each change. */ changes: z.array(z.string()) });
/** Kept with an answer that changed the board. */
export const boardChangeSchema = z.object({ boardId: z.string(), version: z.number().int(), changes: z.array(z.string()) });
export type BoardChange = z.infer<typeof boardChangeSchema>;
