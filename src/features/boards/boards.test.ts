import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { BlockType, BoardCompany, BoardSeries, ResolvedBlock, ResolvedBoard } from '../../contracts/board.ts';
import { newBoard } from '../../lib/board/rules.ts';
import { applyOperations } from '../../lib/board/reduce.ts';
import { ALPHA, BANK, BETA, DOLLAR } from '../../lib/board/testing.ts';
import { blockOfChange, marksBetween, preview } from './changes.ts';
import { arrange, panels, reach, sharedNotes } from './layout.ts';
import { starters } from './starters.ts';

const types = (...list: BlockType[]) => arrange(list.map((type) => ({ type }))).map((x) => `${x.block.type}${x.wide ? ' wide' : ''}`);
const line = (companyId: string, metricKey: string, values: (number | null)[] = [1, 2]): BoardSeries => ({ id: `${companyId}|${metricKey}`, name: `${companyId}, ${metricKey}`, companyId, metricKey, unit: 'percent', currency: null, color: 1, values, reasons: [], ends: [], source: null });
const names = { company: (id: string) => id.toUpperCase(), measure: (key: string) => `measure ${key}` };

describe('how blocks are laid out', () => {
  it('puts charts in pairs and gives figures and tables the whole width', () => {
    assert.deepEqual(types('tiles', 'chart', 'chart', 'compare'), ['tiles wide', 'chart', 'chart', 'compare wide']);
  });
  it('never leaves half a row empty', () => {
    assert.deepEqual(types('chart'), ['chart wide']);
    assert.deepEqual(types('chart', 'compare', 'chart', 'redFlags', 'note'), ['chart wide', 'compare wide', 'chart', 'redFlags', 'note wide']);
  });
});

it('gives a chart that is split into small ones the whole width', () => {
  const split = { type: 'chart' as const, data: { series: ['a', 'b', 'c', 'd', 'e'].map((c) => line(c, 'm')) } };
  assert.deepEqual(arrange([{ type: 'chart' as const }, split, { type: 'chart' as const }]).map((x) => x.wide), [true, true, true]);
});

it('says once for the board what every chart would repeat', () => {
  assert.deepEqual(sharedNotes([{ notes: ['years differ', 'own'] }, { notes: ['years differ'] }, { notes: ['years differ', 'two', 'two'] }]), ['years differ']);
  assert.deepEqual(sharedNotes([{ notes: ['years differ'] }]), []);
});

describe('a chart with too many lines', () => {
  it('stays one chart up to four', () => {
    const four = ['a', 'b', 'c', 'd'].map((c) => line(c, 'm'));
    assert.deepEqual(panels(four, names), [{ title: null, series: four }]);
  });
  it('becomes one small chart for each company when there is one measure', () => {
    const p = panels(['a', 'b', 'c', 'd', 'e'].map((c) => line(c, 'm')), names);
    assert.deepEqual(p.map((x) => [x.title, x.series.length]), [['A', 1], ['B', 1], ['C', 1], ['D', 1], ['E', 1]]);
  });
  it('becomes one for each measure when there are several, and shortens the names', () => {
    const p = panels(['a', 'b', 'c'].flatMap((c) => [line(c, 'm'), line(c, 'n')]), names);
    assert.deepEqual(p.map((x) => [x.title, x.series.map((s) => s.name)]), [['measure m', ['A', 'B', 'C']], ['measure n', ['A', 'B', 'C']]]);
    assert.deepEqual(p.map((x) => x.series.map((s) => s.color)), [[1, 2, 3], [1, 2, 3]], 'a company keeps its colour');
  });
  it('shares one scale and leaves gaps out of it', () => {
    assert.deepEqual(reach([line('a', 'm', [3, null]), line('b', 'm', [-1, 9])]), [-1, 9]);
    assert.deepEqual(reach([line('a', 'm', [null])]), []);
  });
});

const chart = (id: string, metricKeys: string[], companyIds = [ALPHA.id]) => ({ id, type: 'chart', request: { id, type: 'chart', kind: 'line', metricKeys }, heading: id, companyIds, data: null, reason: null, notes: [] }) as unknown as ResolvedBlock;
const board = (...blocks: ResolvedBlock[]): ResolvedBoard => ({ id: 'x', conversationId: 'c', title: 'Alpha', version: 1, canUndo: false, canRedo: false, updatedAt: '', board: newBoard('Alpha', [ALPHA.id]), companies: [ALPHA, BETA], blocks });

describe('what changed on a board', () => {
  it('marks what is new or different, not what only moved', () => {
    const before = board(chart('b1', ['roe']), chart('b2', ['net_margin']));
    const after = board(chart('b2', ['net_margin']), chart('b1', ['roe', 'roa']), chart('b3', ['roce']));
    assert.deepEqual(marksBetween(before, after), { b1: 'changed', b3: 'new' });
    assert.deepEqual(marksBetween(before, before), {});
    assert.deepEqual(marksBetween(null, before), { b1: 'first', b2: 'first' });
  });
  it('marks a block that gained a company', () => {
    assert.deepEqual(marksBetween(board(chart('b1', ['roe'])), board(chart('b1', ['roe'], [ALPHA.id, BETA.id]))), { b1: 'changed' });
  });
  it('shows at once what needs no new figures', () => {
    const b = board(chart('b1', ['roe']), chart('b2', ['roa']), chart('b3', ['roce']));
    const ids = (r: ResolvedBoard) => r.blocks.map((x) => x.id).join();
    assert.equal(ids(preview(b, [{ op: 'moveBlock', blockId: 'b1', position: 2 }])), 'b2,b3,b1');
    assert.equal(ids(preview(b, [{ op: 'removeBlock', blockId: 'b2' }, { op: 'moveBlock', blockId: 'b3', position: 0 }])), 'b3,b1');
    assert.equal(preview(b, [{ op: 'setTitle', title: 'Mine' }]).title, 'Mine');
    assert.equal(preview(b, [{ op: 'setSpan', span: { periodType: 'ANNUAL', count: 10 } }]).board.span.count, 10);
    assert.equal(ids(preview(b, [{ op: 'moveBlock', blockId: 'b9', position: 0 }])), 'b1,b2,b3');
  });
  it('finds the block a line of the chat is about', () => {
    const b = board(chart('b1', ['net_margin']), chart('b2', ['roe']), chart('b3', ['net_margin']));
    assert.equal(blockOfChange('Added a chart of ROE', b), 'b2');
    assert.equal(blockOfChange('Changed a table of ROE to a chart of ROE', b), 'b2');
    assert.equal(blockOfChange('Added a chart of net margin', b), 'b3');
    assert.equal(blockOfChange('Added Beta', b), null);
    assert.equal(blockOfChange('Added a chart of gross margin', b), null);
  });
});

describe('blocks a person can add by hand', () => {
  const labels = (...list: BoardCompany[]) => starters(newBoard('x', list.map((c) => c.id)), list).map((s) => s.label);
  it('offers only what the companies can have', () => {
    assert.deepEqual(labels(ALPHA), ['Key figures', 'Sales and profit', 'Margins', 'Where the money went', 'The accounts', 'Share price', 'What if', 'Accounting checks']);
    assert.ok(labels(ALPHA, DOLLAR).includes('Side by side'));
    assert.ok(!labels(BANK).includes('Where the money went'));
    for (const l of ['Bad loans', 'Asset quality', 'Lending margin']) assert.ok(labels(BANK).includes(l) && !labels(ALPHA).includes(l), l);
    assert.deepEqual(labels(), []);
  });
  it('leaves out what is already there', () => {
    const start = newBoard('x', [ALPHA.id]);
    const done = applyOperations(start, starters(start, [ALPHA])[0].operations, new Map([[ALPHA.id, ALPHA]]));
    assert.ok(done.ok && !starters(done.board, [ALPHA]).some((s) => s.label === 'Key figures'));
  });
});
