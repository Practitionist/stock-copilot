import { z } from 'zod';
import { BOARD_LIMITS, headingField, noteText, operationsWith, requestBlocks, type BlockContent, type BoardOperation } from '../../../contracts/board.ts';
import { passagesUsed } from '../evidence/ledger.ts';
import { checkText, isSafeUncited, quoteIsVerbatim } from '../validation/answer.ts';
import { whatIfProblem } from '../board/what-if.ts';
import { SCENARIO_YEARS, scenarioFields } from '../../../contracts/scenario.ts';
import { defineTool, type ToolContext } from './registry.ts';

const citationIds = (max: number) => z.array(z.string().max(8)).min(1).max(max);
const [tiles, chart, compare, statements, screen, moneyFlow, redFlags, price] = requestBlocks;
const scenario = z.strictObject({ type: z.literal('scenario'), ...headingField, companyId: z.string().min(1).max(40), years: scenarioFields.years.optional().describe('Only when the reader named it'), assumptions: scenarioFields.assumptions.describe('Percent. Only what the reader named'), citationIds: z.array(z.string().max(8)).max(12).optional() });
const modelBlock = z.discriminatedUnion('type', [
  tiles, chart, compare, statements, screen, moneyFlow, redFlags, price, scenario,
  z.strictObject({ type: z.literal('note'), ...headingField, text: noteText.describe('One to three sentences. Same rules as the answer.'), citationIds: citationIds(BOARD_LIMITS.noteCitations) }),
  z.strictObject({ type: z.literal('quotes'), ...headingField, quotes: z.array(z.strictObject({ id: z.string().max(8).describe('Passage id such as p2'), words: z.string().max(700).optional().describe('Exact words to show, copied from the passage') })).min(1).max(BOARD_LIMITS.passages) }),
]);
type ModelOperation = z.infer<ReturnType<typeof operationsWith<typeof modelBlock>>>;
/** Told no twice, the model is wasting the reader's time. */
const MAX_REFUSALS = 2;
const MAX_CHANGES = 6;

/** Turns what the model wrote into what is stored, with the checks an answer gets. Returns what is wrong instead of throwing. */
async function toStored(op: ModelOperation, ctx: ToolContext): Promise<{ op: BoardOperation } | { problem: string }> {
  const { ledger } = ctx;
  const title = op.op === 'setTitle' ? op.title : 'block' in op ? op.block.title : undefined;
  if (title && !isSafeUncited(title, ledger)) return { problem: `The title "${title}" cannot hold figures or advice. Name what is shown.` };
  if (op.op !== 'addBlock' && op.op !== 'updateBlock') return { op };
  const put = (block: BlockContent) => ({ op: { ...op, block } });
  const { block } = op;
  if (block.type === 'note') {
    const issues = checkText({ where: 'note', text: block.text, citationIds: block.citationIds, requireCitation: true, title: block.title }, ledger);
    if (issues.length) return { problem: `The note does not match its sources: ${issues.slice(0, 5).map((i) => i.detail).join('; ')}` };
    if (ctx.freeOfAdvice && !(await ctx.freeOfAdvice(`${block.title ?? ''}\n${block.text}`))) return { problem: 'We could not confirm that the note is free of advice. Leave it out.' };
    const { citationIds: ids, ...rest } = block;
    return put({ ...rest, by: 'COPILOT', citations: ledger.citations([{ text: block.text, citationIds: ids }]), at: new Date().toISOString() });
  }
  if (block.type === 'scenario') {
    const { citationIds: ids = [], years, ...rest } = block;
    const old = op.op === 'updateBlock' ? ctx.board?.board?.blocks.find((b) => b.id === op.blockId) : undefined;
    const kept = old?.type === 'scenario' && old.companyId === block.companyId ? old : null;
    const problem = whatIfProblem({ assumptions: rest.assumptions, years }, { question: ctx.question, facts: ids.flatMap((id) => ledger.facts.get(id) ?? []), kept });
    return problem ? { problem } : put({ ...rest, years: years ?? kept?.years ?? SCENARIO_YEARS.usual });
  }
  if (block.type === 'quotes') {
    const { quotes, ...rest } = block;
    const refs: { chunkId: string; quote: string }[] = [];
    for (const { id, words } of quotes) {
      const p = ledger.passages.get(id);
      if (!p) return { problem: `There is no passage ${id}. Quote only passages you were given.` };
      if (words && !quoteIsVerbatim(words, p.text)) return { problem: `Those words are not in ${id}. Copy them exactly, or leave "words" out.` };
      refs.push({ chunkId: p.passage.chunkId, quote: words ?? passagesUsed(p.text, [ctx.question])[0] });
    }
    const passages = await ctx.board!.port.locate(refs);
    const lost = passages.findIndex((p) => p === null);
    return lost < 0 ? put({ ...rest, passages: passages.filter((p) => p !== null) }) : { problem: `The words of ${quotes[lost].id} cannot be quoted. Leave it out.` };
  }
  return put(block);
}

/** The one tool that changes something, and only the board of this conversation. Undo takes it back. */
export const editBoard = defineTool({
  name: 'editBoard', scope: 'user', timeoutMs: 30_000, maxChars: 4000,
  description: `Change the research board beside the chat. Blocks name companies and measures; our code draws the figures, so never send numbers. All changes in one call are accepted or refused together. Use the metric keys of getFacts.
Blocks: tiles (headline figures), chart (line or bars: measures in one unit; combo: one company, bars then a line), compare (over "latest": companies side by side; over "span": every period), statements, moneyFlow (sales to profit), redFlags, screen, quotes, note, price, scenario (a what-if: the reader's own assumptions in percent, such as operatingMargin 18; our code works out the years ahead).
Leave companyIds out so that a block follows the companies of the board. Set companies before adding blocks. Rupee and dollar amounts cannot share a chart: use margins or growth.`,
  inputSchema: z.object({ operations: z.array(operationsWith(modelBlock)).min(1).max(12) }),
  async execute({ operations }, ctx) {
    const desk = ctx.board;
    if (!desk) return 'Error: there is no board here.';
    if (desk.refusals >= MAX_REFUSALS || desk.saves >= MAX_CHANGES) return 'The board cannot be changed again in this answer. Finish the answer.';
    ctx.onProgress('reading', 'Putting the evidence on the board');
    const stored = await Promise.all(operations.map((op) => toStored(op, ctx)));
    const wrong = stored.flatMap((s, i) => ('problem' in s ? [operations.length > 1 ? `Change ${i + 1}: ${s.problem}` : s.problem] : []));
    const result = wrong.length ? { ok: false as const, problems: wrong, final: false } : await desk.apply(stored.flatMap((s) => ('op' in s ? [s.op] : [])));
    if (!result.ok) {
      desk.refusals += 1;
      return `The board was not changed.\n${result.problems.map((p) => `- ${p}`).join('\n')}\n${result.final || desk.refusals >= MAX_REFUSALS ? 'Do not try again. Finish the answer.' : 'Correct this and try once more.'}`;
    }
    for (const c of desk.onBoard) ctx.ledger.addCompany(c);
    return [`Saved. ${result.changes.join('. ')}.`, ...result.notes, desk.describe()].join('\n');
  },
});
