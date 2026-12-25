import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BOARD_LIMITS, boardOperationInputSchema, boardOperationSchema, boardSchema, type BlockContent, type Board, type BoardOperation } from '../../contracts/board.ts';
import type { Assumptions } from '../../contracts/scenario.ts';
import { describeChanges, headingOf } from './describe.ts';
import { applyOperations } from './reduce.ts';
import { newBoard } from './rules.ts';
import { ALPHA, BANK, BETA, COMPANIES, DOLLAR, EMPTY } from './testing.ts';

const chart = (metricKeys: string[], over: object = {}): BlockContent => ({ type: 'chart', kind: 'line', metricKeys, ...over }) as BlockContent;
const add = (block: BlockContent, position?: number): BoardOperation => ({ op: 'addBlock', block, ...(position === undefined ? {} : { position }) });
function run(board: Board, ...ops: BoardOperation[]) {
  const r = applyOperations(board, ops, COMPANIES);
  assert.ok(r.ok, JSON.stringify(r));
  // Whatever the reducer accepts must be storable and sendable.
  assert.deepEqual(boardSchema.parse(JSON.parse(JSON.stringify(r.board))), r.board);
  for (const o of r.operations) boardOperationSchema.parse(o);
  return r;
}
function refused(board: Board, ...ops: BoardOperation[]): string {
  const r = applyOperations(board, ops, COMPANIES);
  assert.equal(r.ok, false);
  return r.ok ? '' : r.problems.map((p) => p.message).join(' ');
}
const one = newBoard('Alpha', [ALPHA.id]);

describe('changing a board', () => {
  it('adds, moves, changes and removes blocks, keeping ids stable', () => {
    const { board, operations } = run(one, add(chart(['roe'])), add(chart(['roce'])), add({ type: 'redFlags' }, 0));
    assert.deepEqual(board.blocks.map((b) => [b.id, b.type]), [['b3', 'redFlags'], ['b1', 'chart'], ['b2', 'chart']]);
    assert.deepEqual(operations.map((o) => (o.op === 'addBlock' ? [o.blockId, o.position] : null)), [['b1', 0], ['b2', 1], ['b3', 0]]);
    const moved = run(board, { op: 'moveBlock', blockId: 'b3', position: 2 }, { op: 'updateBlock', blockId: 'b1', block: { type: 'compare', over: 'span', metricKeys: ['roe'] } }, { op: 'removeBlock', blockId: 'b2' }).board;
    assert.deepEqual(moved.blocks.map((b) => [b.id, b.type]), [['b1', 'compare'], ['b3', 'redFlags']]);
    // A removed id is not given to something else.
    assert.equal(run(moved, add(chart(['roce']))).board.blocks.at(-1)!.id, 'b4');
  });
  it('gives the same result when its own operations are applied again elsewhere', () => {
    const first = run(one, { op: 'setCompanies', companyIds: [ALPHA.id, BETA.id] }, add(chart(['roe', 'roe'])), { op: 'setSpan', span: { periodType: 'ANNUAL', count: 10 } });
    assert.deepEqual(run(one, ...first.operations).board, first.board);
  });
  it('applies all of a set or none of it, and reports every problem', () => {
    const r = applyOperations(one, [add(chart(['roe'])), add(chart(['ebitda_margin'])), { op: 'removeBlock', blockId: 'b9' }], COMPANIES);
    assert.ok(!r.ok);
    assert.deepEqual(r.problems.map((p) => p.index), [1, 2]);
    assert.match(r.problems[0].message, /no measure called "ebitda_margin"/);
    assert.match(r.problems[1].message, /no block b9.*It has b1/);
    assert.equal(one.blocks.length, 0);
  });
  it('does not change the board it was given', () => {
    const frozen = structuredClone(one);
    run(one, add(chart(['roe'])), { op: 'setTitle', title: 'New' });
    assert.deepEqual(one, frozen);
  });
});

describe('what a board refuses', () => {
  it('unknown companies, and companies that are not on it', () => {
    assert.match(refused(one, { op: 'setCompanies', companyIds: ['NSE:NOPE'] }), /do not know a company/);
    assert.match(refused(one, add(chart(['roe'], { companyIds: [BETA.id] }))), /Beta is not on the board/);
    assert.match(refused(one, add({ type: 'statements', companyId: 'NSE:NOPE', statement: 'income' })), /do not know a company/);
    assert.match(refused(newBoard('Empty'), add(chart(['roe']))), /no company on the board/);
  });
  it('measures that mean nothing for a kind of company, with the reason and what fits', () => {
    const bank = newBoard('Bank', [BANK.id]);
    assert.match(refused(bank, add(chart(['operating_margin']))), /not a meaningful measure for a bank.*Example Bank.*nim/);
    assert.match(refused(bank, add({ type: 'tiles', metricKeys: ['roe', 'beneish_m'] })), /Beneish/);
    assert.match(refused(one, add(chart(['nim']))), /this kind of company/);
    // Side by side it is fine as long as one of them has it: the other cell says why it is empty.
    run(newBoard('Mixed', [ALPHA.id, BANK.id]), add({ type: 'compare', over: 'latest', metricKeys: ['roe', 'operating_margin'] }));
  });
  it('two currencies or two units on one axis', () => {
    const mixed = newBoard('Two', [ALPHA.id, DOLLAR.id]);
    assert.match(refused(mixed, add(chart(['revenue'], { kind: 'bars' }))), /Alpha reports in rupees and Dollar Tech in US dollars/);
    run(mixed, add(chart(['operating_margin'])), add(chart(['revenue'], { companyIds: [DOLLAR.id] })));
    run(newBoard('Unknown', [ALPHA.id, EMPTY.id]), add(chart(['revenue'])));
    assert.match(refused(one, add(chart(['revenue', 'roe']))), /different units/);
    run(one, add(chart(['revenue', 'roe'], { kind: 'combo' })));
    assert.match(refused(mixed, add(chart(['revenue', 'roe'], { kind: 'combo' }))), /exactly two measures and one company/);
  });
  it('too much, repeats, and what is not built yet', () => {
    assert.match(refused(newBoard('Three', [ALPHA.id, BETA.id, EMPTY.id]), add(chart(['roe', 'roce', 'roa']))), /9 lines on one chart/);
    let board = one;
    for (const k of ['income', 'balance', 'cash'] as const) board = run(board, add({ type: 'statements', companyId: ALPHA.id, statement: k })).board;
    assert.match(refused(board, add({ type: 'statements', companyId: ALPHA.id, statement: 'cash', title: 'Again' })), /b3 already shows exactly this/);
    board = { ...board, blocks: Array.from({ length: BOARD_LIMITS.blocks }, (_, i) => ({ id: `b${i + 1}`, type: 'redFlags' as const })) };
    assert.match(refused(board, add(chart(['roe']))), /up to 16 blocks/);
    const whatIf = (assumptions: Assumptions, companyId = ALPHA.id) => add({ type: 'scenario', companyId, years: 3, assumptions });
    assert.equal(run(one, whatIf({ operatingMargin: 18 })).board.blocks.length, 1);
    assert.match(refused(one, whatIf({ loanGrowth: 5 })), /Loan growth a year is not used for this kind of company/);
    assert.match(refused(newBoard('Bank', [BANK.id]), whatIf({ operatingMargin: 18 }, BANK.id)), /is not used for a bank. .* has: loan growth a year/);
    assert.match(refused(one, whatIf({}, BETA.id)), /not on the board/);
  });
  it('a screen that would rank rupees against dollars', () => {
    const screen = (country: 'ALL' | 'IN'): BlockContent => ({ type: 'screen', limit: 10, view: 'list', query: { country, sectors: [], filters: [{ metricKey: 'revenue', operator: 'GT', value: 1e9 }] } });
    assert.match(refused(one, add(screen('ALL'))), /cannot be compared/);
    run(one, add(screen('IN')));
  });
});

describe('changing the companies', () => {
  it('lets blocks that follow the board grow, and keeps a chart that cannot', () => {
    const start = run(newBoard('Dollar', [DOLLAR.id]), add(chart(['operating_margin'])), add(chart(['revenue'], { kind: 'bars' }))).board;
    const r = run(start, { op: 'setCompanies', companyIds: [DOLLAR.id, ALPHA.id] });
    assert.deepEqual(r.board.blocks.map((b) => ('companyIds' in b ? b.companyIds : undefined)), [undefined, [DOLLAR.id]]);
    assert.match(r.notes.join(), /chart of revenue shows only Dollar Tech. Dollar Tech reports in US dollars and Alpha in rupees/);
  });
  it('takes away what was only about a company that left', () => {
    const start = run(newBoard('Two', [ALPHA.id, BETA.id]), add({ type: 'moneyFlow', companyId: ALPHA.id }), add(chart(['roe'], { companyIds: [ALPHA.id] })), add(chart(['roce'], { companyIds: [ALPHA.id, BETA.id] })), add(chart(['roa']))).board;
    const { board } = run(start, { op: 'setCompanies', companyIds: [BETA.id] });
    assert.deepEqual(board.blocks.map((b) => [b.id, 'companyIds' in b ? b.companyIds : undefined]), [['b3', [BETA.id]], ['b4', undefined]]);
  });
  it('drops measures that no longer apply when a bank takes over', () => {
    const start = run(one, add({ type: 'tiles', metricKeys: ['roe', 'operating_margin'] }), add(chart(['operating_margin']))).board;
    const { board, notes } = run(start, { op: 'setCompanies', companyIds: [BANK.id] });
    assert.deepEqual(board.blocks.map((b) => ('metricKeys' in b ? b.metricKeys : null)), [['roe']]);
    assert.match(notes.join(), /chart of operating margin \(EBIT\) was removed/);
  });
});

describe('the shape of a request', () => {
  const parse = (op: unknown) => boardOperationInputSchema.safeParse(op).success;
  it('has no room for a figure', () => {
    assert.ok(parse(add(chart(['roe']))));
    assert.ok(!parse(add(chart(['roe'], { values: [1, 2, 3] }))));
    assert.ok(!parse(add({ type: 'tiles', metricKeys: ['roe'], value: 20 } as never)));
  });
  it('does not let a browser write as the copilot or bring its own sources', () => {
    assert.ok(parse(add({ type: 'note', text: 'Mine' } as never)));
    assert.ok(!parse(add({ type: 'note', text: 'Mine', by: 'COPILOT', citations: [] })));
  });
  it('is limited in size', () => {
    assert.ok(!parse({ op: 'setCompanies', companyIds: Array(11).fill('NSE:A') }));
    assert.ok(!parse(add({ type: 'note', text: 'x'.repeat(1201) } as never)));
    assert.ok(!parse({ op: 'setSpan', span: { periodType: 'ANNUAL', count: 50 } }));
  });
});

describe('words for changes', () => {
  it('says what was done in plain English', () => {
    const { board, operations } = run(newBoard('Two', [ALPHA.id]), { op: 'setCompanies', companyIds: [ALPHA.id, BETA.id] }, add(chart(['operating_margin'])), { op: 'setSpan', span: { periodType: 'QUARTER', count: 8 } });
    assert.deepEqual(describeChanges(newBoard('Two', [ALPHA.id]), operations, COMPANIES), ['Added Beta', 'Added a chart of operating margin (EBIT)', 'Set the board to the last 8 quarters']);
    const five = { companyIds: ['a', 'b', 'c', 'd', 'e'] }, on = (block: object, period?: string) => headingOf(block as BlockContent, five, new Map(), period);
    // Turned into a table, a chart of one measure still says which measure.
    assert.equal(on({ type: 'compare', over: 'span', metricKeys: ['gross_npa'] }), 'Gross NPA (bad loans): every period');
    assert.equal(on({ type: 'compare', over: 'latest', metricKeys: ['gross_npa', 'net_npa', 'nim', 'roe'] }, 'year to Mar 2026'), 'All 5 side by side: year to Mar 2026');
    assert.equal(on({ type: 'chart', kind: 'rank', metricKeys: ['nim'] }, 'year to Mar 2026'), 'Net interest margin (NIM): year to Mar 2026');
    assert.equal(headingOf(board.blocks[0], board, COMPANIES), 'Operating margin (EBIT): Alpha and Beta');
    assert.deepEqual(describeChanges(board, [{ op: 'removeBlock', blockId: 'b1' }], COMPANIES), ['Removed a chart of operating margin (EBIT)']);
  });
  it('keeps the companies in a title up to date, and what was asked about them', () => {
    const start = { ...newBoard('Alpha: margins', [ALPHA.id]) };
    const title = (t: string, ids: string[]) => { const r = applyOperations({ ...start, title: t }, [{ op: 'setCompanies', companyIds: ids }], COMPANIES); assert.ok(r.ok); return r.board.title; };
    assert.equal(title('Alpha: margins', [ALPHA.id, BETA.id]), 'Alpha and Beta: margins');
    assert.equal(title('Alpha', [ALPHA.id, BETA.id]), 'Alpha and Beta');
    assert.equal(title('Alphabet soup', [ALPHA.id, BETA.id]), 'Alphabet soup');
    assert.equal(title('Mine', [BETA.id]), 'Mine');
  });
});
