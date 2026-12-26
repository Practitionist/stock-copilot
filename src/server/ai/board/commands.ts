import type { BlockContent, Board, BoardBlock, BoardOperation } from '../../../contracts/board.ts';
import { BOARD_LIMITS } from '../../../contracts/board.ts';
import type { InstrumentRef } from '../../../contracts/company.ts';
import { METRIC_BY_KEY, METRICS } from '../../../contracts/metrics.ts';
import { applyOperations, contentOf } from '../../../lib/board/reduce.ts';
import { companiesOf, type Companies } from '../../../lib/board/rules.ts';
import { topicMetrics } from '../evidence/topics.ts';
import { chartsFor, namedBlocks, SPAN, spanIn } from './compose.ts';

/**
 * Plain orders about the board, such as "add Wipro" or "make it a table". Each pattern must match everything that was
 * typed: anything with more in it is a question, and goes to the copilot. So a command is quick, free and predictable.
 */
export type Command = { kind: 'change'; operations: BoardOperation[] } | { kind: 'undo' | 'redo' } | { kind: 'refused'; message: string };
export interface CommandContext {
  board: Board; known: Companies;
  /** The one company this text names, or null. */
  findCompany(text: string): Promise<InstrumentRef | null>;
  /** The same with the currency of its accounts, added to `known`. */
  learn(ids: readonly string[]): Promise<void>;
}

const refuse = (message: string): Command => ({ kind: 'refused', message });
const change = (...operations: BoardOperation[]): Command => ({ kind: 'change', operations });
const POLITE = /^(?:(?:please|pls|now|ok(?:ay)?|and|then|also|can\s+you|could\s+you|would\s+you)[\s,]+)+/i;
const TAIL = /(?:[\s,]+(?:please|pls|thanks|thank\s+you|too|as\s+well|now|instead)|\s+(?:to|on|from|in)\s+(?:the\s+|this\s+|my\s+)?board|[\s.!?]+)+$/i;
const tidy = (s: string) => s.replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim().replace(POLITE, '').replace(TAIL, '').trim();
const parts = (s: string) => s.split(/\s*,\s*(?:and\s+)?|\s+(?:and|&)\s+/i).map((x) => x.replace(/^(?:the|its|their)\s+/i, '').trim()).filter(Boolean);

const KIND: [RegExp, (b: BoardBlock) => boolean][] = [
  [/^(?:price\s+chart|share\s+price(?:\s+chart)?)$/, (b) => b.type === 'price'], [/^(?:charts?|graphs?|plots?)$/, (b) => b.type === 'chart'], [/^tables?$/, (b) => b.type === 'compare' || b.type === 'statements'],
  [/^(?:tiles?|headline\s+figures|key\s+figures)$/, (b) => b.type === 'tiles'], [/^(?:red\s+flags?|accounting\s+checks?)$/, (b) => b.type === 'redFlags'], [/^(?:money\s+flow|sankey)$/, (b) => b.type === 'moneyFlow'],
  [/^(?:statements?|balance\s+sheet|profit\s+and\s+loss|cash\s?flow\s+statement)$/, (b) => b.type === 'statements'], [/^(?:quotes?|passages?)$/, (b) => b.type === 'quotes'], [/^notes?$/, (b) => b.type === 'note'], [/^(?:screen|list)$/, (b) => b.type === 'screen'],
  [/^(?:blocks?|one|item|thing)$/, () => true],
];
const ORDER: Record<string, number> = { first: 0, top: 0, second: 1, third: 2, fourth: 3, fifth: 4 };
/** "the last chart", "chart 2", "the margin chart", "it". Undefined when the words do not name a block at all, null when there is none. */
function findBlock(words: string, board: Board): BoardBlock | null | undefined {
  const text = words.toLowerCase().replace(/^(?:the|that|this|my)\s+(?=\S)/, '');
  if (/^(?:it|that|this)$/.test(text)) return board.blocks.findLast((b) => b.type === 'chart' || b.type === 'compare') ?? board.blocks.at(-1) ?? null;
  const m = /^(?:(first|top|second|third|fourth|fifth|last|latest|bottom)\s+)?(.+?)(?:\s+(\d{1,2}))?$/.exec(text)!;
  const [, order, noun, number] = m;
  const kind = KIND.find(([p]) => p.test(noun))?.[1];
  if (kind) { const found = board.blocks.filter(kind); return (number ? found[Number(number) - 1] : order && order in ORDER ? found[ORDER[order]] : found.at(-1)) ?? null; }
  const about = /^(.+?)\s+(chart|graph|table|tiles?)$/.exec(noun);
  const keys = about ? metricsNamed(about[1]) : [];
  if (!about || !keys.length) return undefined;
  const wanted = KIND.find(([p]) => p.test(about[2]))![1];
  return board.blocks.findLast((b) => wanted(b) && 'metricKeys' in b && b.metricKeys.some((k) => keys.includes(k))) ?? null;
}

/** Words a measure is made of. Any other word, such as a company's name, makes it more than a plain order. */
const MEASURE_WORDS = new Set([...METRICS.flatMap((d) => d.label.toLowerCase().split(/[^a-z]+/)), ...'a an of the its their margins returns return on capital assets debts borrowing borrowings leverage sales turnover profits earnings income flow flows npa npas gnpa gnpas nnpa nnpas non performing nonperforming stressed loan advances ratios growth rate e b pat'.split(' ')]);
const KINDS_OF_COMPANY = ['GENERAL', 'BANK'] as const;
/** Measures a short phrase names, with nothing else in it. */
function metricsNamed(phrase: string): string[] {
  const text = phrase.replace(/^(?:a\s+|an\s+|the\s+)?(?:(?:line|bar)\s+)?(?:chart|graph|table)\s+(?:of|for|with|showing)\s+/i, '').replace(/\s+(?:chart|graph|over\s+time|trend|history)$/i, '');
  const found = parts(text).map((p) => {
    if (p.toLowerCase().split(/[^a-z]+/).some((w) => w && !MEASURE_WORDS.has(w))) return [];
    const topics = KINDS_OF_COMPANY.map((k) => topicMetrics(p, k));
    const asked = [...new Set(topics.flatMap((t) => t.asked))];
    // "GNPAs/NNPAs" names two. Other phrases that touch several measures mean the first.
    const both = asked.filter((k) => k === 'gross_npa' || k === 'net_npa');
    return both.length > 1 ? both : asked.length ? asked.slice(0, 1) : [...new Set(topics.flatMap((t) => t.keys))].slice(0, 3);
  });
  return found.some((f) => !f.length) ? [] : [...new Set(found.flat())];
}

async function companiesNamed(phrase: string, ctx: CommandContext): Promise<InstrumentRef[] | null> {
  // "Larsen and Toubro" is one company, so the whole phrase is tried first.
  const whole = await ctx.findCompany(phrase);
  if (whole) return [whole];
  const each = parts(phrase);
  if (each.length < 2) return null;
  const found = await Promise.all(each.map((p) => ctx.findCompany(p)));
  return found.every((f) => f !== null) ? found : null;
}

function reshape(block: BoardBlock, to: string, board: Board): BlockContent | string {
  const want = /table/.test(to) ? 'table' : /bar/.test(to) ? 'bars' : 'line';
  if (block.type !== 'chart' && block.type !== 'compare') return 'Only a chart or a table can be turned into the other.';
  const base = { ...(block.title ? { title: block.title } : {}), ...(block.companyIds ? { companyIds: block.companyIds } : {}) };
  if (want === 'table') return { type: 'compare', over: 'span', metricKeys: block.metricKeys, ...base };
  if (block.type === 'chart') return { ...(contentOf(block) as Extract<BlockContent, { type: 'chart' }>), kind: want };
  // A table can hold more than one chart can, so the first measures that share a unit are kept.
  const unit = METRIC_BY_KEY.get(block.metricKeys[0])?.unit;
  const room = Math.max(1, Math.min(BOARD_LIMITS.chartMetrics, Math.floor(BOARD_LIMITS.chartSeries / Math.max(1, companiesOf(block, board).length))));
  return { type: 'chart', kind: want, metricKeys: block.metricKeys.filter((k) => METRIC_BY_KEY.get(k)?.unit === unit).slice(0, room), ...base };
}

const ADD = /^(?:add|include|bring\s+in|put\s+in|insert)\s+(.+)$/i;
const SHOW = /^(?:show(?:\s+me)?|plot|chart|draw|graph)\s+(.+)$/i;

async function one(raw: string, ctx: CommandContext): Promise<Command | null> {
  const text = tidy(raw);
  const { board } = ctx;
  if (!text || text.length > 120) return null;
  if (/^(?:undo(?:\s+(?:that|it|this|the\s+last\s+(?:change|one)))?|take\s+that\s+back|go\s+back(?:\s+one\s+step)?)$/i.test(text)) return { kind: 'undo' };
  if (/^redo(?:\s+(?:that|it))?$/i.test(text)) return { kind: 'redo' };
  if (/^(?:clear|empty|reset)(?:\s+(?:the|this)\s+board|\s+everything)?$/i.test(text) || /^(?:remove|delete)\s+everything$/i.test(text)) return board.blocks.length ? change(...board.blocks.map((b) => ({ op: 'removeBlock' as const, blockId: b.id }))) : refuse('The board is already empty.');

  const span = new RegExp(`^(?:(?:show(?:\\s+me)?|use|go\\s+back|make\\s+it|change(?:\\s+it)?\\s+to|switch\\s+to|set\\s+(?:it\\s+)?to|over|for)\\s+)?${SPAN.source}$`, 'i').test(text) ? spanIn(text) : null;
  if (span) return change({ op: 'setSpan', span });
  if (/^(?:(?:show|use|switch\s+to|make\s+it|go)\s+)?(?:quarterly|quarters|by\s+quarter)(?:\s+(?:figures|data|numbers|view))?$/i.test(text)) return change({ op: 'setSpan', span: { periodType: 'QUARTER', count: 9 } });
  if (/^(?:(?:show|use|switch\s+to|make\s+it|go)\s+)?(?:yearly|annual|annually|by\s+year)(?:\s+(?:figures|data|numbers|view))?$/i.test(text)) return change({ op: 'setSpan', span: { periodType: 'ANNUAL', count: 8 } });

  const named = /^(?:rename\s+(?:it|this|the\s+board)\s+(?:to|as)|(?:call|name)\s+(?:it|this|the\s+board)|(?:set|change)\s+the\s+title\s+to)\s+"?(.+?)"?$/i.exec(text);
  if (named) return named[1].length <= BOARD_LIMITS.title ? change({ op: 'setTitle', title: named[1] }) : refuse(`A title can have up to ${BOARD_LIMITS.title} letters.`);

  const shape = /^(?:make|turn|change|convert|show|switch)\s+(.+?)\s+(?:(?:in)?to\s+|as\s+)?(?:a\s+|an\s+)?(table|bar\s+chart|bar\s+graph|bars|line\s+chart|line\s+graph|lines?)$/i.exec(text);
  if (shape) {
    const block = findBlock(shape[1], board);
    if (block === null) return refuse('There is no such block on the board.');
    if (block) { const next = reshape(block, shape[2].toLowerCase(), board); return typeof next === 'string' ? refuse(next) : change({ op: 'updateBlock', blockId: block.id, block: next }); }
  }

  const move = /^move\s+(.+?)\s+(?:to\s+(?:the\s+)?)?(top|bottom|start|end|first|last|up|down)$/i.exec(text);
  if (move) {
    const block = findBlock(move[1], board);
    if (block === null) return refuse('There is no such block on the board.');
    if (block) {
      const at = board.blocks.indexOf(block), where = move[2].toLowerCase();
      return change({ op: 'moveBlock', blockId: block.id, position: /top|start|first/.test(where) ? 0 : where === 'up' ? Math.max(0, at - 1) : where === 'down' ? Math.min(board.blocks.length - 1, at + 1) : board.blocks.length - 1 });
    }
  }

  const remove = /^(?:remove|delete|drop|take\s+(?:out|away|off)|get\s+rid\s+of|hide)\s+(.+)$/i.exec(text);
  if (remove) {
    const block = findBlock(remove[1], board);
    if (block) return change({ op: 'removeBlock', blockId: block.id });
    if (block === null) return refuse('There is no such block on the board.');
    const gone = await companiesNamed(remove[1], ctx);
    if (!gone) return null;
    const left = board.companyIds.filter((id) => !gone.some((c) => c.id === id));
    return left.length === board.companyIds.length ? refuse(`${gone[0].name} is not on the board.`) : change({ op: 'setCompanies', companyIds: left });
  }

  const swap = /^(?:replace|swap)\s+(.+?)\s+(?:with|for|by)\s+(.+)$/i.exec(text);
  if (swap) {
    const [from, to] = await Promise.all([ctx.findCompany(swap[1]), ctx.findCompany(swap[2])]);
    if (!from || !to) return null;
    return board.companyIds.includes(from.id) ? change({ op: 'setCompanies', companyIds: board.companyIds.map((id) => (id === from.id ? to.id : id)) }) : refuse(`${from.name} is not on the board.`);
  }

  const against = /^compare\s+(?:it\s+|this\s+|them\s+)?(?:with|to|against)\s+(.+)$/i.exec(text);
  const adding = ADD.exec(text) ?? against;
  const phrase = (adding ?? SHOW.exec(text))?.[1];
  if (!phrase) return null;
  const onBoard = board.companyIds.flatMap((id) => ctx.known.get(id) ?? []);
  if (!against) {
    const special = phrase.replace(/^(?:a|an|the)\s+/i, '').split(' ').length <= 5 ? namedBlocks(phrase, onBoard) : [];
    if (special.length) return change(...special.map((block) => ({ op: 'addBlock' as const, block })));
    const keys = metricsNamed(phrase);
    if (keys.length) {
      if (!onBoard.length) return refuse('There is no company on the board yet. Add one first.');
      const charts: BlockContent[] = /^(?:a\s+|the\s+)?table\b/i.test(phrase) ? [{ type: 'compare', over: 'span', metricKeys: keys }] : chartsFor(keys, onBoard, board);
      // With nothing that fits, the board's own answer says why.
      return change(...(charts.length ? charts : [{ type: 'chart' as const, kind: 'line' as const, metricKeys: keys.slice(0, 1) }]).map((block) => ({ op: 'addBlock' as const, block })));
    }
  }
  // "Show Wipro" may ask for a board of its own. Only "add" is plain.
  const joining = adding ? await companiesNamed(phrase, ctx) : null;
  if (!joining) return null;
  const fresh = joining.filter((c) => !board.companyIds.includes(c.id));
  if (!fresh.length) return refuse(`${joining[0].name} is already on the board.`);
  if (board.companyIds.length + fresh.length > BOARD_LIMITS.companies) return refuse(`A board holds up to ${BOARD_LIMITS.companies} companies. Remove one first.`);
  return change({ op: 'setCompanies', companyIds: [...board.companyIds, ...fresh.map((c) => c.id)] });
}

/** One order, or several joined with "and": "add Wipro and show 10 years". Null when any part is something else. */
export async function readCommand(text: string, ctx: CommandContext): Promise<Command | null> {
  const whole = await one(text, ctx);
  if (whole) return whole;
  const pieces = tidy(text).split(/\s*(?:,\s*(?:and\s+|then\s+)?|;|\s+and\s+then\s+|\s+then\s+|\s+and\s+)(?=(?:add|show|use|make|turn|change|remove|delete|drop|move|rename|call|replace|switch|compare)\b)/i).filter(Boolean);
  if (pieces.length < 2 || pieces.length > 4) return null;
  const operations: BoardOperation[] = [];
  let board = ctx.board;
  for (const piece of pieces) {
    const command = await one(piece, { ...ctx, board });
    if (command?.kind === 'refused') return command;
    if (command?.kind !== 'change') return null;
    await ctx.learn(command.operations.flatMap((op) => (op.op === 'setCompanies' ? op.companyIds : [])));
    const r = applyOperations(board, command.operations, ctx.known);
    // The desk says why when the changes are applied together.
    if (r.ok) board = r.board;
    operations.push(...command.operations);
  }
  return change(...operations);
}
