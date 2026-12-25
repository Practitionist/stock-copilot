import { BOARD_LIMITS, type BlockContent, type Board, type BoardBlock, type BoardOperation } from '../../contracts/board.ts';
import { METRIC_BY_KEY } from '../../contracts/metrics.ts';
import { applies, autoTitle, blockProblem, chartProblem, companiesOf, list, metricNames, type Companies } from './rules.ts';

export interface Problem { /** Place of the operation in the list. */ index: number; message: string }
export type Reduced =
  /** `operations` are the ones given, with the id of every new block filled in. `notes` say what else had to change. */
  | { ok: true; board: Board; operations: BoardOperation[]; notes: string[] }
  | { ok: false; problems: Problem[] };

export function contentOf(block: BoardBlock): BlockContent { const content: Partial<BoardBlock> = { ...block }; delete content.id; return content as BlockContent; }
const unique = <T>(items: readonly T[]) => [...new Set(items)];
/** The same measure or company twice says nothing more. */
function tidy(block: BlockContent): BlockContent {
  const out = { ...block } as BlockContent & { metricKeys?: string[]; companyIds?: string[] };
  if (out.metricKeys) out.metricKeys = unique(out.metricKeys);
  if (out.companyIds) out.companyIds = unique(out.companyIds);
  return out;
}
const key = (v: unknown): string => JSON.stringify(v, (_, x: unknown) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x));
/** Apart from its title, and from when a note was written. */
const same = (a: BlockContent, b: BlockContent) => key({ ...a, title: undefined, at: undefined }) === key({ ...b, title: undefined, at: undefined });

/**
 * Applies a set of changes, or none of them. Pure, and the only place that decides what a board may hold: the server
 * runs it before saving and a browser may run it to show a change at once. `companies` must hold every company named.
 */
export function applyOperations(start: Board, operations: readonly BoardOperation[], companies: Companies): Reduced {
  let board = start;
  const problems: Problem[] = [];
  const done: BoardOperation[] = [];
  const notes: string[] = [];
  operations.forEach((op, index) => {
    const step = apply(board, op, companies);
    if ('problem' in step) problems.push({ index, message: step.problem });
    else { board = step.board; done.push(step.operation); notes.push(...step.notes ?? []); }
  });
  return problems.length ? { ok: false, problems } : { ok: true, board, operations: done, notes };
}

type Step = { board: Board; operation: BoardOperation; notes?: string[] } | { problem: string };

function apply(board: Board, op: BoardOperation, companies: Companies): Step {
  const { blocks } = board;
  const at = 'blockId' in op && op.op !== 'addBlock' ? blocks.findIndex((b) => b.id === op.blockId) : -1;
  if ('blockId' in op && op.op !== 'addBlock' && at < 0) return { problem: `There is no block ${op.blockId} on the board.${blocks.length ? ` It has ${list(blocks.map((b) => b.id))}.` : ' It is empty.'}` };
  const put = (next: BoardBlock[]): Board => ({ ...board, blocks: next });
  switch (op.op) {
    case 'setTitle': return { board: { ...board, title: op.title }, operation: op };
    case 'setSpan': {
      const most = op.span.periodType === 'ANNUAL' ? BOARD_LIMITS.maxYears : BOARD_LIMITS.maxQuarters;
      if (op.span.count < BOARD_LIMITS.minPeriods) return { problem: `A board shows at least ${BOARD_LIMITS.minPeriods} periods, so that a change can be seen.` };
      return op.span.count > most ? { problem: `A board can show up to ${most} ${op.span.periodType === 'ANNUAL' ? 'years' : 'quarters'}.` } : { board: { ...board, span: op.span }, operation: op };
    }
    case 'setCompanies': {
      const ids = unique(op.companyIds);
      const stranger = ids.find((id) => !companies.has(id));
      if (stranger) return { problem: `We do not know a company with the id "${stranger}".` };
      // A title that lists the companies, alone or before what is asked about them, keeps doing so.
      const [was, now] = [autoTitle(board.companyIds, companies), autoTitle(ids, companies)];
      const renamed = was && ids.length && (board.title === was || board.title.startsWith(`${was}: `)) ? now + board.title.slice(was.length) : board.title;
      const title = renamed.length <= BOARD_LIMITS.title ? renamed : now;
      const next = { ...board, title, companyIds: ids };
      const settled = blocks.map((b) => settle(b, board, next, companies));
      return { board: { ...next, blocks: settled.flatMap((s) => s.block ?? []) }, operation: { ...op, companyIds: ids }, notes: unique(settled.flatMap((s) => s.note ?? [])) };
    }
    case 'addBlock': {
      if (blocks.length >= BOARD_LIMITS.blocks) return { problem: `A board holds up to ${BOARD_LIMITS.blocks} blocks. Remove one first.` };
      const block = tidy(op.block);
      const wrong = blockProblem(block, board, companies);
      if (wrong) return { problem: wrong };
      const twin = blocks.find((b) => same(contentOf(b), block));
      if (twin) return { problem: `Block ${twin.id} already shows exactly this.` };
      const position = Math.min(op.position ?? blocks.length, blocks.length);
      // Always our own number, so the server and every browser agree on it.
      const id = `b${board.nextBlock}`;
      return { board: { ...put(blocks.toSpliced(position, 0, { id, ...block })), nextBlock: board.nextBlock + 1 }, operation: { ...op, blockId: id, position, block } };
    }
    case 'updateBlock': {
      const block = tidy(op.block);
      const wrong = blockProblem(block, board, companies);
      return wrong ? { problem: wrong } : { board: put(blocks.with(at, { id: op.blockId, ...block })), operation: { ...op, block } };
    }
    case 'moveBlock': return { board: put(blocks.toSpliced(at, 1).toSpliced(Math.min(op.position, blocks.length - 1), 0, blocks[at])), operation: op };
    case 'removeBlock': return { board: put(blocks.toSpliced(at, 1)), operation: op };
  }
}

/**
 * Keeps a block valid when the companies change. It narrows what no longer fits, and says so, instead of refusing:
 * adding Wipro, which reports in rupees, leaves a chart of Infosys's dollar sales as it is.
 */
function settle(block: BoardBlock, before: Board, after: Board, companies: Companies): { block: BoardBlock | null; note?: string } {
  if (block.type === 'screen' || block.type === 'quotes' || block.type === 'note') return { block };
  if ('companyId' in block) return { block: after.companyIds.includes(block.companyId) ? block : null };
  if (after.companyIds.length === 0) return { block: null };
  let b = block;
  if (b.companyIds) {
    const left = b.companyIds.filter((id) => after.companyIds.includes(id));
    if (!left.length) return { block: null };
    b = left.length === b.companyIds.length ? b : { ...b, companyIds: left };
  }
  const mine = () => companiesOf(b, after).flatMap((id) => companies.get(id) ?? []);
  if (b.type === 'chart') {
    // One company has no order. Its years are the next best thing.
    const chart = b.kind === 'rank' && mine().length === 1 ? { ...b, kind: 'line' as const, since: undefined, until: undefined } : b;
    const wrong = chartProblem(chart, mine());
    if (!wrong) return { block: chart };
    // Those already on it stay; otherwise as many of the new ones as fit together.
    const stayed = mine().filter((c) => companiesOf(block, before).includes(c.id));
    const keep = stayed.length && !chartProblem(chart, stayed) ? stayed
      : mine().reduce<ReturnType<typeof mine>>((kept, c) => (chartProblem(chart.kind === 'combo' ? { ...chart, kind: 'line', metricKeys: [chart.metricKeys[0]] } : chart, [...kept, c]) || (chart.kind === 'combo' && kept.length) ? kept : [...kept, c]), []);
    if (!keep.length || chartProblem(chart, keep)) return { block: null, note: `The chart of ${metricNames(chart.metricKeys)} was removed. ${wrong}` };
    return { block: { ...chart, companyIds: keep.map((c) => c.id) }, note: `The chart of ${metricNames(chart.metricKeys)} shows only ${list(keep.map((c) => c.short))}. ${wrong}` };
  }
  if ('metricKeys' in b) {
    const keys = b.metricKeys.filter((k) => { const d = METRIC_BY_KEY.get(k); return d && mine().some((c) => applies(d, c)); });
    if (!keys.length) return { block: null };
    if (keys.length < b.metricKeys.length) b = { ...b, metricKeys: keys };
  }
  return { block: b };
}
