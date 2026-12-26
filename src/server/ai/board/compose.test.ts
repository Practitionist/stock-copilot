import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Board, BoardCompany } from '../../../contracts/board.ts';
import { METRICS } from '../../../contracts/metrics.ts';
import { applyOperations } from '../../../lib/board/reduce.ts';
import { newBoard } from '../../../lib/board/rules.ts';
import { ALPHA, BANK, BETA, COMPANIES, DOLLAR } from '../../../lib/board/testing.ts';
import { composeBoard, spanIn } from './compose.ts';

const everything = new Map([...COMPANIES.keys()].map((id) => [id, new Set(METRICS.map((m) => m.key as string))]));
function draw(question: string, companies: BoardCompany[], board: Board | null = null, held = everything): Board {
  const operations = composeBoard({ question, companies, board, known: COMPANIES, held });
  const r = applyOperations(board ?? newBoard(''), operations, COMPANIES);
  assert.ok(r.ok, JSON.stringify(r)); // never proposes what the board would refuse
  return r.board;
}
const shape = (b: Board) => b.blocks.map((x) => `${x.type}${'metricKeys' in x ? `:${x.metricKeys.join('+')}` : ''}`);

describe('a board without a model', () => {
  it('gives an overview of one company', () => {
    const b = draw('How is Alpha doing?', [ALPHA]);
    assert.deepEqual([b.title, b.companyIds], ['Alpha: overview', [ALPHA.id]]);
    assert.deepEqual(shape(b), ['tiles:revenue+net_income+roce+operating_margin+ocf+debt_to_equity', 'chart:revenue+net_income', 'chart:gross_margin+operating_margin+net_margin', 'moneyFlow', 'redFlags']);
  });
  it('is about what was asked, over the years that were asked', () => {
    const b = draw('How has the operating margin of Alpha moved over the last ten years?', [ALPHA]);
    assert.deepEqual([b.title, b.span.count], ['Alpha: operating margin (EBIT)', 10]);
    assert.ok(shape(b).includes('chart:operating_margin'));
    assert.ok(shape(draw('What are the risks for Alpha?', [ALPHA])).includes('redFlags'));
    assert.ok(shape(draw('Show me the balance sheet of Alpha', [ALPHA])).includes('statements'));
  });
  it('compares side by side, with growth instead of amounts when the currencies differ', () => {
    const b = draw('Compare Alpha and Beta', [ALPHA, BETA]);
    assert.deepEqual(shape(b).map((s) => s.split(':')[0]), ['chart', 'chart', 'compare', 'redFlags']);
    const mixed = draw('Compare the revenue of Alpha and Dollar Tech', [ALPHA, DOLLAR]);
    assert.equal(shape(mixed)[0], 'chart:revenue_growth_yoy');
  });
  it('shows the balance sheet of a bank whose debt was asked about', () => {
    const b = draw('karza kitna hai', [BANK]);
    assert.deepEqual(shape(b), ['statements']);
    assert.ok(b.blocks[0].type === 'statements' && b.blocks[0].statement === 'balance');
    assert.match(b.title, /: debt$/);
  });
  it('uses the measures of a bank for a bank', () => {
    const b = draw('How is Example Bank doing?', [BANK]);
    assert.ok(shape(b)[0].includes('nim'));
    assert.ok(!JSON.stringify(b).includes('operating_margin'));
  });
  it('draws nothing for a company without accounts, and keeps the company for when they come', () => {
    const none = draw('How is Alpha doing?', [ALPHA], null, new Map());
    assert.deepEqual([none.companyIds, none.title, none.blocks], [[ALPHA.id], 'Alpha: overview', []]);
    assert.ok(draw('How is Alpha doing?', [ALPHA], none).blocks.length > 3, 'asked again with accounts it draws them');
  });
  it('leaves out charts it knows to be empty', () => {
    const b = draw('How is Alpha doing?', [ALPHA], null, new Map([[ALPHA.id, new Set(['revenue'])]]));
    assert.deepEqual(shape(b).filter((s) => /tiles|chart/.test(s)), ['tiles:revenue', 'chart:revenue']);
  });
  it('adds to the board it finds instead of starting again', () => {
    const start = draw('How is Alpha doing?', [ALPHA]);
    const b = draw('What about ROCE?', [], start);
    assert.deepEqual(b.blocks.slice(0, start.blocks.length), start.blocks);
    assert.deepEqual(shape(b).slice(start.blocks.length), ['chart:roce']);
    assert.deepEqual(draw('What about ROCE?', [], b), b, 'asking again changes nothing');
    assert.deepEqual(draw('How is Beta doing?', [BETA], start).companyIds, [ALPHA.id, BETA.id]);
  });
  it('lists companies when the question is about none', () => {
    const [s] = draw('Which companies have ROCE above 20%?', []).blocks;
    assert.ok(s?.type === 'screen');
    assert.deepEqual(s.query.filters, [{ metricKey: 'roce', operator: 'GT', value: 20 }]);
    assert.deepEqual(draw('Hello there', []).blocks, []);
  });
  it('is named after what was asked, so that two boards of one company differ', () => {
    const title = (q: string, ...of: BoardCompany[]) => draw(q, of).title;
    assert.equal(title('Compare the margins of Alpha and Beta', ALPHA, BETA), 'Alpha and Beta: margins');
    assert.equal(title('Compare Alpha and Beta', ALPHA, BETA), 'Alpha and Beta: side by side');
    assert.equal(title('Where does the money go at Alpha?', ALPHA), 'Alpha: where the money goes');
    assert.equal(title('What are the risks for Alpha?', ALPHA), 'Alpha: risks');
    assert.equal(title('Why did Alpha lose the Oslo contract?', ALPHA), 'Why did Alpha lose the Oslo contract');
    assert.ok(title(`Why did Alpha ${'really '.repeat(30)}change?`, ALPHA).length <= 80);
  });
  it('reads a span from words', () => {
    assert.deepEqual([spanIn('over five years'), spanIn('the last 8 quarters'), spanIn('this year')], [{ count: 5, periodType: 'ANNUAL' }, { count: 8, periodType: 'QUARTER' }, null]);
  });
  it('draws how far each of many moved, once, beside what is there', () => {
    const many = Array.from({ length: 5 }, (_, i) => ({ ...BANK, id: `NSE:MANY${i}`, short: `Many ${i}` })), known = new Map(many.map((c) => [c.id, c])), held = new Map(many.map((c) => [c.id, new Set(['net_npa', 'gross_npa', 'nim'])]));
    const ask = (question: string, board: Board | null, change: Parameters<typeof composeBoard>[0]['change']) => { const r = applyOperations(board ?? newBoard(''), composeBoard({ question, companies: board ? [] : many, board, known, held, focus: many[0].id, change }), known); assert.ok(r.ok, JSON.stringify(r)); return r.board; };
    const charts = (b: Board) => b.blocks.flatMap((x) => (x.type === 'chart' ? [`${x.kind}:${x.metricKeys.join('+')}:${x.since ?? ''}-${x.until ?? ''}`] : []));
    const first = ask('Gross non-performing assets, net non-performing assets and net interest margins of all private banks', null, null);
    assert.deepEqual(charts(first), ['gross_npa', 'net_npa', 'nim'].flatMap((k) => [`rank:${k}:-`, `line:${k}:-`]));
    const moved = { keys: ['net_npa'], from: 2022, to: 2026 }, next = ask('Which improved its net NPA the most since 2022?', first, moved);
    assert.deepEqual(charts(next).slice(6), ['rank:net_npa:2022-2026']);
    assert.equal(ask('Which improved its net NPA the most since 2022?', next, moved).blocks.length, next.blocks.length);
    assert.deepEqual(charts(ask('Which cut net NPA most between 2022 and 2025?', null, { ...moved, to: 2025 })), ['rank:net_npa:2022-2025', 'rank:net_npa:-', 'line:net_npa:-']);
  });
  it('keeps what was asked on a board of many: an amount, a measure nobody has, a year, and the whole group', () => {
    const many = Array.from({ length: 5 }, (_, i) => ({ ...BANK, id: `NSE:MANY${i}`, short: `Many ${i}` })), known = new Map(many.map((c) => [c.id, c])), held = new Map(many.map((c) => [c.id, new Set(['net_npa', 'nim', 'net_income'])]));
    const ask = (question: string, board: Board | null = null, more: object = {}) => { const r = applyOperations(board ?? newBoard(''), composeBoard({ question, companies: board ? [] : many, board, known, held, ...more }), known); assert.ok(r.ok, JSON.stringify(r)); return r.board; };
    const charts = (b: Board) => b.blocks.flatMap((x) => (x.type === 'chart' ? [`${x.kind}:${x.metricKeys.join('+')}:${x.since ?? ''}-${x.until ?? ''}`] : [])), table = (b: Board) => b.blocks.flatMap((x) => (x.type === 'compare' ? x.metricKeys : []));
    assert.deepEqual(charts(ask('Compare the net profit of all private banks')), ['rank:net_income:-']);
    const missing = ask('Compare the cost of funds of all private banks');
    assert.ok(table(missing).includes('cost_of_funds')); assert.ok(!charts(missing).join().includes('cost_of_funds'));
    const level = new Map([['net_npa', 2022]]), old = ask('Rank private banks by net NPA in 2022', null, { level });
    assert.deepEqual(charts(old), ['rank:net_npa:-2022']);
    assert.deepEqual(charts(ask('And in 2022?', ask('Net NPA of all private banks'), { level })), ['rank:net_npa:-', 'rank:net_npa:-2022']);
    // An old year in order is not the order of today.
    assert.deepEqual(charts(ask('Rank private banks by net NPA now', old)), ['rank:net_npa:-2022', 'rank:net_npa:-']);
    // A chart of two of them is not the chart of all.
    const change = { keys: ['net_npa'], from: 2022, to: 2026 }, two = applyOperations(ask('Net NPA of all private banks'), [{ op: 'addBlock', block: { type: 'chart', kind: 'rank', metricKeys: ['net_npa'], since: 2022, until: 2026, companyIds: [many[0].id, many[1].id] } }], known);
    assert.ok(two.ok); assert.equal(charts(ask('Which improved its net NPA the most since 2022?', two.board, { change })).filter((c) => c === 'rank:net_npa:2022-2026').length, 2);
  });
  it('hears how long somebody worked as a life and not as a span, and draws the years when they are asked for', () => {
    for (const q of ['I spent thirty-two years in banking. Show me gross NPA, year by year', 'After 30 years in the industry, show gross NPA', 'I have 5 years of experience. Gross NPA please']) assert.equal(spanIn(q), null, q);
    assert.deepEqual([spanIn('last 5 years'), spanIn('over three years'), spanIn('thirty-two years in banking, last 5 years please')?.count], [{ count: 5, periodType: 'ANNUAL' }, { count: 3, periodType: 'ANNUAL' }, 5]);
    const many = Array.from({ length: 5 }, (_, i) => ({ ...BANK, id: `NSE:MANY${i}`, short: `Many ${i}` })), known = new Map(many.map((c) => [c.id, c])), held = new Map(many.map((c) => [c.id, new Set(['gross_npa'])]));
    const kinds = (question: string) => composeBoard({ question, companies: many, board: null, known, held }).flatMap((o) => (o.op === 'addBlock' && o.block.type === 'chart' ? [o.block.kind] : []));
    assert.deepEqual([kinds('Gross NPA of all private banks, year by year, with charts'), kinds('Gross NPA of all private banks')], [['rank', 'line'], ['rank']]);
  });
});
