import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { BlockContent, Board, BoardOperation } from '../../../contracts/board.ts';
import { applyOperations } from '../../../lib/board/reduce.ts';
import { newBoard } from '../../../lib/board/rules.ts';
import { ALPHA, BANK, BETA, COMPANIES, DOLLAR } from '../../../lib/board/testing.ts';
import { readCommand } from './commands.ts';

const blocks: BlockContent[] = [{ type: 'tiles', metricKeys: ['revenue'] }, { type: 'chart', kind: 'line', metricKeys: ['operating_margin'] }, { type: 'chart', kind: 'line', metricKeys: ['roe'] }, { type: 'redFlags' }];
const made = applyOperations(newBoard('Alpha', [ALPHA.id]), blocks.map((block) => ({ op: 'addBlock' as const, block })), COMPANIES);
assert.ok(made.ok);
const board = made.board;
const names: Record<string, string> = { alpha: ALPHA.id, beta: BETA.id, 'dollar tech': DOLLAR.id, 'example bank': BANK.id };
const read = (text: string, on: Board = board) => readCommand(text, { board: on, known: COMPANIES, findCompany: async (t) => COMPANIES.get(names[t.toLowerCase()] ?? '') ?? null, learn: async () => undefined });
const ops = async (text: string, on?: Board): Promise<BoardOperation[]> => { const c = await read(text, on); assert.equal(c?.kind, 'change', `${text}: ${JSON.stringify(c)}`); return c!.kind === 'change' ? c.operations : []; };
/** What the board looks like after the words. */
async function after(text: string, on: Board = board): Promise<Board> { const r = applyOperations(on, await ops(text, on), COMPANIES); assert.ok(r.ok, `${text}: ${JSON.stringify(r)}`); return r.board; }

describe('plain orders', () => {
  it('changes the companies', async () => {
    for (const t of ['add Beta', 'Please add beta to the board.', 'include Beta too', 'compare with Beta', 'can you compare it with Beta?']) assert.deepEqual((await after(t)).companyIds, [ALPHA.id, BETA.id], t);
    assert.deepEqual((await after('add Beta and Example Bank')).companyIds, [ALPHA.id, BETA.id, BANK.id]);
    assert.deepEqual((await after('replace Alpha with Beta')).companyIds, [BETA.id]);
    assert.deepEqual((await after('remove Beta', await after('add Beta'))).companyIds, [ALPHA.id]);
    assert.match(JSON.stringify(await read('add Alpha')), /already on the board/);
    assert.match(JSON.stringify(await read('remove Beta')), /not on the board/);
  });
  it('changes the span', async () => {
    for (const t of ['show 10 years', 'last ten years', 'show me the last 10 years', 'make it 10 yrs please', 'over 10 years']) assert.deepEqual((await after(t)).span, { periodType: 'ANNUAL', count: 10 }, t);
    assert.deepEqual((await after('show 8 quarters')).span, { periodType: 'QUARTER', count: 8 });
    assert.equal((await after('show quarterly')).span.periodType, 'QUARTER');
  });
  it('finds the block that is meant', async () => {
    assert.deepEqual((await after('remove the last chart')).blocks.map((b) => b.id), ['b1', 'b2', 'b4']);
    assert.deepEqual((await after('delete the first chart')).blocks.map((b) => b.id), ['b1', 'b3', 'b4']);
    assert.deepEqual((await after('remove chart 1')).blocks.map((b) => b.id), ['b1', 'b3', 'b4']);
    assert.deepEqual((await after('drop the operating margin chart')).blocks.map((b) => b.id), ['b1', 'b3', 'b4']);
    assert.deepEqual((await after('get rid of the red flags')).blocks.map((b) => b.id), ['b1', 'b2', 'b3']);
    assert.deepEqual((await after('move the last chart to the top')).blocks.map((b) => b.id), ['b3', 'b1', 'b2', 'b4']);
    assert.deepEqual((await after('clear the board')).blocks, []);
    assert.match(JSON.stringify(await read('remove the table')), /no such block/);
  });
  it('turns charts into tables and back, in place', async () => {
    const table = await after('make it a table');
    assert.deepEqual(table.blocks[2], { id: 'b3', type: 'compare', over: 'span', metricKeys: ['roe'] });
    assert.deepEqual((await after('turn the table into a line chart', table)).blocks[2], { id: 'b3', type: 'chart', kind: 'line', metricKeys: ['roe'] });
    const bars = (await after('show the first chart as bars')).blocks[1];
    assert.ok(bars.type === 'chart' && bars.kind === 'bars' && bars.id === 'b2');
  });
  it('adds charts and other blocks by name', async () => {
    const last = async (t: string, on?: Board) => (await after(t, on)).blocks.at(-1);
    assert.deepEqual(await last('add ROCE'), { id: 'b5', type: 'chart', kind: 'line', metricKeys: ['roce'] });
    assert.deepEqual(await last('show revenue and net profit'), { id: 'b5', type: 'chart', kind: 'bars', metricKeys: ['revenue', 'net_income'] });
    assert.deepEqual(await last('add a chart of debt to equity'), { id: 'b5', type: 'chart', kind: 'line', metricKeys: ['debt_to_equity'] });
    assert.equal((await last('add the balance sheet'))?.type, 'statements');
    // Two currencies get a chart each.
    const two = await after('add Dollar Tech');
    assert.deepEqual((await after('add revenue', two)).blocks.slice(-2).map((b) => 'companyIds' in b && b.companyIds), [[ALPHA.id], [DOLLAR.id]]);
  });
  it('keeps both measures of "GNPAs/NNPAs"', async () => {
    const bank = applyOperations(newBoard('B', [BANK.id]), [{ op: 'addBlock', block: { type: 'chart', kind: 'line', metricKeys: ['roe'] } }], COMPANIES); assert.ok(bank.ok);
    for (const t of ['show a table of GNPAs/NNPAs', 'show a table of GNPAs and NNPAs']) assert.ok((await after(t, bank.board)).blocks.some((b) => b.type === 'compare' && b.metricKeys.join() === 'gross_npa,net_npa'), t);
  });
  it('reads several orders at once, renames and undoes', async () => {
    const b = await after('add Beta and show 10 years');
    assert.deepEqual([b.companyIds.length, b.span.count], [2, 10]);
    assert.equal((await after('rename the board to "Two mills"')).title, 'Two mills');
    assert.equal((await read('undo that'))?.kind, 'undo');
    assert.equal((await read('redo'))?.kind, 'redo');
  });
});

describe('everything else is a question', () => {
  for (const t of ['Why did margins fall?', 'add Beta’s margins', 'show me how Beta makes money', 'What changed in the last 10 years?', 'compare the margins of Alpha and Beta over 10 years', 'show companies with ROCE above 20', 'add a paragraph about the plant', 'remove the risk of a downturn', 'make it a good investment', 'show Beta', ''])
    it(`"${t}"`, async () => assert.equal(await read(t), null));
});
