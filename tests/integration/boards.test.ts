import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { call, closeDb, seedCatalogue, signUp, type Person } from './auth.support.ts';
import { clearMarket, makeFiling, makeInstrument, makeMetric, statementItems } from '../fixtures/market/factories.ts';
import { BOARD_LIMITS, type BoardOperationInput, type ResolvedBlock, type ResolvedBoard } from '@/contracts';
import { db } from '@/server/db';
import { filingService } from '@/server/filings';
import { boardPreviews } from '@/server/boards';
import { resolveBoard } from '@/server/boards/resolve';
import { commitChange, insertBoard, loadBoard } from '@/server/boards/store';
import { contentOf } from '@/lib/board/reduce';
import { newBoard } from '@/lib/board/rules';
import * as boards from '@/app/api/boards/route';
import * as boardRoute from '@/app/api/boards/[id]/route';
import * as operations from '@/app/api/boards/[id]/operations/route';
import * as undo from '@/app/api/boards/[id]/undo/route';
import * as redo from '@/app/api/boards/[id]/redo/route';

const YEARS = [2026, 2025, 2024, 2023];
const statement = (instrumentId: string, year: number, month: string, currency: string, items: object) => db.statementPeriod.create({ data: { instrumentId, basis: 'CONSOLIDATED', periodType: 'ANNUAL', periodEnd: new Date(`${year}-${month}`), fiscalLabel: `FY${year}`, currency, items: statementItems(items), source: 'fixture', licence: 'TEST' } });
before(async () => {
  await seedCatalogue();
  await clearMarket();
  // One reports in dollars and closes in March, one in rupees and closes in March, one in dollars and closes in September, and a bank.
  await makeInstrument({ id: 'NSE:DOL', name: 'Dollar Tech Limited', country: 'IN', coverage: true });
  await makeInstrument({ id: 'NSE:RUP', name: 'Rupee Mills Limited', country: 'IN', coverage: true });
  await makeInstrument({ id: 'NASDAQ:SEP', name: 'September Inc', coverage: true });
  await makeInstrument({ id: 'NSE:NONE', name: 'Nodata Limited', country: 'IN' });
  await db.instrument.update({ where: { id: (await makeInstrument({ id: 'NSE:BNK', name: 'Example Bank Limited', country: 'IN', coverage: true })).id }, data: { entityType: 'BANK' } });
  for (const [i, y] of YEARS.entries()) {
    const latest = { isLatest: i === 0 };
    await makeMetric('NSE:DOL', 'operating_margin', 20 + i, { ...latest, periodEnd: `${y}-03-31` });
    // 2024 is missing on purpose.
    if (y !== 2024) await makeMetric('NSE:RUP', 'operating_margin', 10 + i / 4, { ...latest, periodEnd: `${y}-03-31`, currency: 'INR' });
    await makeMetric('NSE:DOL', 'revenue', 1000 * (4 - i), { ...latest, periodEnd: `${y}-03-31` });
    await makeMetric('NSE:RUP', 'revenue', 70_000 * (4 - i), { ...latest, periodEnd: `${y}-03-31`, currency: 'INR' });
    await makeMetric('NASDAQ:SEP', 'operating_margin', 30 + i, { ...latest, periodEnd: `${y - 1}-09-27` });
    await makeMetric('NSE:BNK', 'roe', 15 - i, { ...latest, periodEnd: `${y}-03-31`, currency: 'INR' });
    await statement('NSE:DOL', y, '03-31', 'USD', { revenue: 1000 * (4 - i), netIncome: 100 * (4 - i), operatingCashFlow: 90, capex: 30 });
    await statement('NSE:RUP', y, '03-31', 'INR', { revenue: 70_000 * (4 - i) });
  }
  await statement('NASDAQ:SEP', 2025, '09-27', 'USD', {});
  await statement('NSE:BNK', 2026, '03-31', 'INR', {});
});
after(closeDb);

const post = (p: Person, handler: unknown, id: string, body: object, method = 'POST') => call(handler, p.browser.request('/api/boards/x', method, body), { id });
const get = (p: Person, id: string) => call(boardRoute.GET, p.browser.request('/api/boards/x'), { id });
const asBoard = (r: { status: number; body: unknown }, status = 200): ResolvedBoard => { assert.equal(r.status, status, JSON.stringify(r.body)); return r.body as ResolvedBoard; };
const create = async (p: Person, companyIds: string[] = ['NSE:DOL', 'NSE:RUP']) => asBoard(await call(boards.POST, p.browser.request('/api/boards', 'POST', { companyIds })), 201);
const change = (p: Person, b: ResolvedBoard, ...ops: BoardOperationInput[]) => post(p, operations.POST, b.id, { expectedVersion: b.version, operations: ops });
const add = (block: object): BoardOperationInput => ({ op: 'addBlock', block }) as BoardOperationInput;
const line = (metricKeys: string[], over: object = {}) => add({ type: 'chart', kind: 'line', metricKeys, ...over });
type Data<T extends ResolvedBlock['type']> = NonNullable<Extract<ResolvedBlock, { type: T }>['data']>;
const data = <T extends ResolvedBlock['type']>(b: ResolvedBoard, type: T, n = 0): Data<T> => { const found = b.blocks.filter((x) => x.type === type)[n]; assert.ok(found?.data, `${type}: ${found?.reason}`); return found.data as Data<T>; };

describe('filling a board', () => {
  let p: Person;
  before(async () => { p = await signUp('board'); });

  it('shows on every block exactly what the database holds', async () => {
    const b = asBoard(await change(p, await create(p), line(['operating_margin']), add({ type: 'tiles', metricKeys: ['revenue', 'operating_margin'] }), add({ type: 'compare', over: 'latest', metricKeys: ['revenue', 'operating_margin'] }), add({ type: 'compare', over: 'span', metricKeys: ['revenue'] }), add({ type: 'chart', kind: 'bars', metricKeys: ['revenue'], companyIds: ['NSE:DOL'] })));
    const rows = await db.metricValue.findMany({ where: { instrumentId: { in: ['NSE:DOL', 'NSE:RUP'] } } });
    const stored = (id: string, key: string, end: string | null) => rows.find((r) => r.instrumentId === id && r.key === key && r.periodEnd.toISOString().slice(0, 10) === end)?.value ?? null;
    const series = [...data(b, 'chart').series, ...data(b, 'chart', 1).series, ...(data(b, 'compare', 1) as { series: Data<'chart'>['series'] }).series];
    assert.equal(series.length, 5);
    let checked = 0;
    for (const s of series) for (const [i, v] of s.values.entries()) {
      assert.equal(v, stored(s.companyId, s.metricKey, s.ends[i]), `${s.id} ${s.ends[i]}`);
      assert.equal(v === null, s.reasons[i] !== null);
      if (v !== null) checked += 1;
    }
    assert.equal(checked, 19);
    for (const t of data(b, 'tiles').tiles) assert.equal(t.series.latest?.value, stored(t.companyId, t.series.definition.key, '2026-03-31'));
    const table = data(b, 'compare');
    assert.ok(table.over === 'latest');
    for (const r of table.rows) for (const c of r.cells) assert.equal(c.point?.value, stored(c.companyId, r.metricKey, '2026-03-31'));
    // Margins share a scale. Dollars and rupees do not, and the block says so.
    assert.deepEqual(table.rows.map((r) => r.cells.map((c) => c.share)), [[null, null], [100, 50]]);
    assert.match(b.blocks[2].notes.join(), /not converted: Dollar Tech in US dollars, Rupee Mills in rupees/);
    assert.deepEqual(series.filter((s) => s.metricKey === 'revenue').map((s) => s.currency), ['USD', 'USD', 'INR']);
    assert.ok(series.every((s) => s.source?.source === 'fixture'));
  });
  it('puts companies in order by how far they moved, and says who lacks a year', async () => {
    // One of them has no 2026 yet, so all are counted to 2025.
    const rank = (over: object) => add({ type: 'chart', kind: 'rank', metricKeys: ['operating_margin'], ...over });
    const b = asBoard(await change(p, await create(p, ['NSE:DOL', 'NSE:RUP', 'NASDAQ:SEP']), rank({ since: 2023 }), rank({ since: 2024 })));
    const moved = (n: number) => data(b, 'chart', n).series.map((s) => [s.companyId, s.values, s.change]);
    assert.deepEqual(moved(0), [['NSE:RUP', [10.75, 10.25], -0.5], ['NSE:DOL', [23, 21], -2], ['NASDAQ:SEP', [32, 30], -2]]);
    assert.deepEqual(data(b, 'chart').periods.map((x) => x.short.slice(-4)), ['2023', '2025']);
    assert.ok(!moved(1).some(([id]) => id === 'NSE:RUP'));
    assert.match(b.blocks[1].notes.join(), /Rupee Mills: not in the comparison, because we have no figure for/);
    // Each end has the report it was read from, and one year can be asked for by itself.
    await db.metricValue.updateMany({ where: { instrumentId: 'NSE:DOL', key: 'operating_margin', periodEnd: new Date('2023-03-31') }, data: { inputs: { statementIds: [], items: [], licence: 'TEST', source: 'older report', sourceUrl: 'https://example.com/2023', asOf: '2023-03-31', currency: null } } });
    const again = asBoard(await change(p, await create(p, ['NSE:DOL', 'NSE:RUP']), rank({ since: 2023, until: 2025 }), rank({ until: 2023 })));
    const dollar = data(again, 'chart').series.find((x) => x.companyId === 'NSE:DOL')!;
    assert.deepEqual([dollar.earlier?.source, dollar.source?.source], ['older report', 'fixture']);
    assert.deepEqual(data(again, 'chart', 1).series.map((x) => [x.companyId, x.values, x.source?.source]), [['NSE:DOL', [23], 'older report'], ['NSE:RUP', [10.75], 'fixture']]);
    // Only a percentage has points to move by, and a change needs its years in order.
    const from = await create(p);
    for (const block of [{ metricKeys: ['revenue'], since: 2023 }, { since: 2025, until: 2024 }, { kind: 'line', since: 2023 }]) assert.equal((await change(p, from, rank(block))).status, 400, JSON.stringify(block));
  });
  it('says why there is no order in a year with empty figures, and gives no single year to figures of two', async () => {
    for (const id of ['NSE:DOL', 'NSE:RUP']) await makeMetric(id, 'gross_margin', null, { periodEnd: '2024-03-31', isLatest: false });
    await makeMetric('NSE:DOL', 'roce', 11, { periodEnd: '2026-03-31' }); await makeMetric('NSE:RUP', 'roce', 9, { periodEnd: '2025-03-31' });
    const b = asBoard(await change(p, await create(p), add({ type: 'chart', kind: 'rank', metricKeys: ['gross_margin'], until: 2024 }), add({ type: 'compare', over: 'latest', metricKeys: ['roce', 'operating_margin', 'revenue', 'net_margin'] })));
    assert.equal(b.blocks[0].data, null); assert.match(b.blocks[0].reason ?? '', /2024/);
    assert.doesNotMatch(b.blocks[1].heading, /2026/);
  });
  it('keeps the place of a year without a report, with the reason', async () => {
    const c = data(asBoard(await change(p, await create(p), line(['operating_margin']))), 'chart');
    assert.deepEqual(c.periods.map((x) => x.short), ['2023', '2024', '2025', '2026']);
    const rup = c.series.find((s) => s.companyId === 'NSE:RUP')!;
    assert.deepEqual([rup.values[1], rup.reasons[1], rup.ends[1]], [null, 'We hold no report for this period.', null]);
  });
  it('lines up companies whose years end in different months, and says so', async () => {
    const b = asBoard(await change(p, await create(p, ['NSE:DOL', 'NASDAQ:SEP']), line(['operating_margin'])));
    const c = data(b, 'chart');
    assert.deepEqual(c.periods.map((x) => x.label), ['Years that ended in 2022', 'Years that ended in 2023', 'Years that ended in 2024', 'Years that ended in 2025', 'Years that ended in 2026']);
    assert.deepEqual(c.series.map((s) => s.ends), [[null, '2023-03-31', '2024-03-31', '2025-03-31', '2026-03-31'], ['2022-09-27', '2023-09-27', '2024-09-27', '2025-09-27', null]]);
    assert.match(b.blocks[0].notes.join(), /close their years in different months/);
  });
  it('reads statements, the money flow and red flags', async () => {
    const b = asBoard(await change(p, await create(p), { op: 'setSpan', span: { periodType: 'ANNUAL', count: 3 } }, add({ type: 'statements', statement: 'cash', companyId: 'NSE:DOL' }), add({ type: 'moneyFlow', companyId: 'NSE:DOL' }), add({ type: 'redFlags' }), add({ type: 'price', companyId: 'NSE:RUP' })));
    const s = data(b, 'statements');
    assert.deepEqual(s.lines.map((l) => [l.periodEnd, l.values.revenue, l.currency]), [['2026-03-31', 4000, 'USD'], ['2025-03-31', 3000, 'USD'], ['2024-03-31', 2000, 'USD']]);
    assert.ok(s.rows.some((r) => r.key === 'freeCashFlow'));
    assert.equal(data(b, 'moneyFlow').line.values.netIncome, 400);
    assert.deepEqual(data(b, 'redFlags').companies.map((c) => c.companyId), ['NSE:DOL', 'NSE:RUP']);
    assert.equal(data(b, 'price').instrument.id, 'NSE:RUP');
  });
  it('gives a reason instead of an empty block', async () => {
    const b = asBoard(await change(p, await create(p, ['NSE:NONE']), line(['roe']), add({ type: 'tiles', metricKeys: ['roe'] }), add({ type: 'statements', statement: 'income', companyId: 'NSE:NONE' }), add({ type: 'redFlags' })));
    for (const block of b.blocks) assert.match(block.reason ?? JSON.stringify((block.data as Data<'tiles'>).tiles.map((t) => t.reason)), /do not have the accounts/);
    const q = asBoard(await change(p, await create(p, ['NSE:DOL']), { op: 'setSpan', span: { periodType: 'QUARTER', count: 8 } }, line(['operating_margin'])));
    assert.match(q.blocks[0].reason ?? '', /We hold no quarterly figures/);
  });
  it('draws the first chart of a board in small, from the same figures, for its owner only', async () => {
    const owner = await signUp('preview');
    const b = asBoard(await change(owner, await create(owner), line(['operating_margin'])));
    const [mine, ...rest] = await boardPreviews(owner.id, 5);
    assert.equal(rest.length, 0);
    assert.deepEqual([mine.id, mine.conversationId, mine.blockCount], [b.id, b.conversationId, 1]);
    assert.equal(mine.picture?.label, 'Operating margin (EBIT)');
    assert.deepEqual(mine.picture?.lines.map((l) => [l.name, l.color, l.values]), [['Dollar Tech', 1, [23, 22, 21, 20]], ['Rupee Mills', 2, [10.75, null, 10.25, 10]]]);
    assert.deepEqual(await boardPreviews((await signUp('stranger')).id, 5), []);
  });
  it('runs a screen through the screener', async () => {
    const b = asBoard(await change(p, await create(p, []), add({ type: 'screen', limit: 5, view: 'list', query: { country: 'ALL', sectors: [], filters: [{ metricKey: 'operating_margin', operator: 'GTE', value: 20 }] } })));
    assert.deepEqual(data(b, 'screen').rows.map((r) => [r.instrument.id, r.values.operating_margin]).sort(), [['NASDAQ:SEP', 30], ['NSE:DOL', 20]]);
  });
});

describe('versions', () => {
  it('undoes and redoes, and a change after an undo starts a new branch', async () => {
    const p = await signUp('board');
    const v1 = await create(p);
    const v2 = asBoard(await change(p, v1, line(['operating_margin'])));
    const v3 = asBoard(await change(p, v2, { op: 'setTitle', title: 'Renamed' }));
    assert.deepEqual([v1.version, v2.version, v3.version, v1.canUndo, v3.canUndo, v3.canRedo], [1, 2, 3, false, true, false]);
    const back = asBoard(await post(p, undo.POST, v1.id, { expectedVersion: 3 }));
    assert.deepEqual([back.version, back.title, back.canRedo, back.blocks.length], [2, v1.title, true, 1]);
    assert.equal(asBoard(await post(p, redo.POST, v1.id, { expectedVersion: 2 })).title, 'Renamed');
    asBoard(await post(p, undo.POST, v1.id, { expectedVersion: 3 }));
    const branch = asBoard(await change(p, back, { op: 'removeBlock', blockId: 'b1' }));
    assert.deepEqual([branch.version, branch.canRedo], [4, false]);
    asBoard(await post(p, undo.POST, v1.id, { expectedVersion: 4 }));
    assert.equal(asBoard(await post(p, redo.POST, v1.id, { expectedVersion: 2 })).version, 4);
    const start = await post(p, undo.POST, (await create(p)).id, { expectedVersion: 1 });
    assert.deepEqual([start.status, start.body.error?.message], [409, 'There is nothing to undo.']);
  });
  it('lets one of several changes made at once through, and tells the others', async () => {
    const p = await signUp('board');
    const b = await create(p);
    const results = await Promise.all(['A', 'B', 'C', 'D'].map((title) => change(p, b, { op: 'setTitle', title })));
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409, 409, 409]);
    const now = asBoard(await get(p, b.id));
    assert.equal(now.version, 2);
    assert.equal(now.title, (results.find((r) => r.status === 200)!.body as unknown as ResolvedBoard).title);
    assert.deepEqual(results.find((r) => r.status === 409)!.body.error?.details, { version: 2 });
    assert.equal(await db.boardVersion.count({ where: { boardId: b.id } }), 2);
  });
  it('makes a repeated request once', async () => {
    const p = await signUp('board');
    const b = await create(p);
    const body = { expectedVersion: 1, idempotencyKey: randomUUID(), operations: [line(['operating_margin'])] };
    const all = await Promise.all([1, 2, 3].map(() => post(p, operations.POST, b.id, body)));
    const last = asBoard(await post(p, operations.POST, b.id, body));
    assert.deepEqual([...all.map((r) => r.status), last.version, last.blocks.length], [200, 200, 200, 2, 1]);
  });
  it('keeps a limited history', async () => {
    const p = await signUp('board');
    const b = await create(p);
    for (let i = 1; i <= BOARD_LIMITS.versions + 5; i += 1) assert.equal(await commitChange({ userId: p.id, by: 'PERSON' }, b.id, i, { operations: [], board: newBoard(`T${i}`) }), i + 1);
    assert.equal(await db.boardVersion.count({ where: { boardId: b.id } }), BOARD_LIMITS.versions);
  });
  it('changes nothing when one part of a set is refused', async () => {
    const p = await signUp('board');
    const b = await create(p);
    const r = await change(p, b, line(['operating_margin']), add({ type: 'chart', kind: 'bars', metricKeys: ['revenue'] }));
    assert.equal(r.status, 400);
    assert.match(r.body.error!.message, /Dollar Tech reports in US dollars and Rupee Mills in rupees/);
    assert.equal(asBoard(await get(p, b.id)).version, 1);
    assert.equal((await change(p, b, add({ type: 'chart', kind: 'line', metricKeys: ['roe'], values: [1] }))).status, 400);
  });
});

describe('whose board it is', () => {
  it('is found, changed and deleted by its owner only', async () => {
    const [p, other] = [await signUp('board'), await signUp('board')];
    const b = await create(p);
    const tries = [get(other, b.id), change(other, b, { op: 'setTitle', title: 'Mine now' }), post(other, undo.POST, b.id, { expectedVersion: 1 }), post(other, redo.POST, b.id, { expectedVersion: 1 }), post(other, boardRoute.PATCH, b.id, { title: 'x' }, 'PATCH'), post(other, boardRoute.DELETE, b.id, {}, 'DELETE')];
    assert.deepEqual((await Promise.all(tries)).map((r) => r.status), [404, 404, 404, 404, 404, 404]);
    assert.deepEqual((await call(boards.GET, other.browser.request('/api/boards'))).body, { boards: [] });
    assert.deepEqual((await call(boards.GET, other.browser.request(`/api/boards?conversation=${b.conversationId}`))).body, { board: null });
    assert.equal((await call(boards.POST, other.browser.request('/api/boards', 'POST', { conversationId: b.conversationId }))).status, 404);
    assert.equal((await call(boards.GET, p.browser.request(`/api/boards?conversation=${b.conversationId}`))).body.board && 1, 1);
    const [row] = (await call(boards.GET, p.browser.request('/api/boards'))).body.boards as { id: string; companyIds: string[]; blockCount: number }[];
    assert.deepEqual([row.id, row.companyIds, row.blockCount], [b.id, ['NSE:DOL', 'NSE:RUP'], 0]);
    assert.equal(asBoard(await post(p, boardRoute.PATCH, b.id, { title: 'Two mills' }, 'PATCH')).title, 'Two mills');
    assert.equal((await post(p, boardRoute.DELETE, b.id, {}, 'DELETE')).status, 204);
    assert.equal((await get(p, b.id)).status, 404);
    assert.ok(await db.conversation.findUnique({ where: { id: b.conversationId } }), 'the conversation stays');
  });
  it('has one board for each conversation, however many ask at once, and a cap for each person', async () => {
    const p = await signUp('board');
    const { id: conversationId } = await db.conversation.create({ data: { userId: p.id, title: 'c' } });
    const made = await Promise.all([1, 2, 3].map(() => call(boards.POST, p.browser.request('/api/boards', 'POST', { conversationId }))));
    assert.deepEqual(made.map((r) => r.status).sort(), [201, 409, 409]);
    assert.deepEqual(made.find((r) => r.status === 409)!.body.error?.details, { boardId: made.find((r) => r.status === 201)!.body.id });
    const ids = Array.from({ length: BOARD_LIMITS.perPerson - 1 }, () => randomUUID());
    await db.conversation.createMany({ data: ids.map((id) => ({ id, userId: p.id, title: 'x' })) });
    await db.board.createMany({ data: ids.map((id) => ({ userId: p.id, conversationId: id, title: 'x' })) });
    const over = await call(boards.POST, p.browser.request('/api/boards', 'POST', {}));
    assert.deepEqual([over.status, over.body.error?.code], [402, 'PLAN_LIMIT']);
    assert.equal(await db.conversation.count({ where: { userId: p.id } }), BOARD_LIMITS.perPerson, 'no empty conversation is left behind');
  });
  it('goes with its conversation', async () => {
    const p = await signUp('board');
    const b = await create(p);
    await db.conversation.delete({ where: { id: b.conversationId } });
    assert.equal(await db.boardVersion.count({ where: { boardId: b.id } }), 0);
  });
});

describe('quotes and notes', () => {
  const words = 'The Pune plant will close in March and staff will move to Nashik.';
  const cite = (filingId: string) => ({ type: 'passage' as const, id: 'p1', filingId, filingTitle: 'Secret memo', page: 1, section: null, quote: words, provenance: { source: 'upload', sourceUrl: null, asOf: '2026-01-01', licence: 'USER' as const } });
  async function withUpload(p: Person) {
    const filing = await makeFiling('NSE:DOL', [{ text: `Opening words are here. ${words} Closing words are here.`, page: 3 }], { ownerUserId: p.id, licence: 'USER', title: 'Secret memo' });
    const run = await db.aiRun.create({ data: { userId: p.id, kind: 'QUICK_ANSWER', status: 'SUCCEEDED', input: {}, evidence: { passages: [{ id: 'p1', chunkId: filing.chunks[0].id, filingId: filing.id }] }, output: { message: { citations: [cite(filing.id)] } } } });
    return { filing, run };
  }
  it('shows the exact words, only to someone who may read the document', async () => {
    const [p, other] = [await signUp('board'), await signUp('board')];
    const { run, filing } = await withUpload(p);
    const quotes = add({ type: 'quotes', runId: run.id, citationIds: ['p1'] });
    const b = asBoard(await change(p, await create(p), quotes));
    const [q] = data(b, 'quotes').quotes;
    assert.deepEqual([q.quote, q.page, q.filingTitle], [words, 3, 'Secret memo']);
    assert.ok(!JSON.stringify(b.board).includes('Pune'), 'the board itself holds no words of the document');
    // Another person can use neither the run nor the passage itself.
    const theirs = await create(other);
    assert.equal((await change(other, theirs, quotes)).status, 404);
    const stolen = b.board.blocks[0].type === 'quotes' ? b.board.blocks[0].passages : [];
    const r = asBoard(await change(other, theirs, add({ type: 'quotes', passages: stolen })));
    assert.equal(r.blocks[0].data, null);
    assert.ok(!JSON.stringify(r).includes('Pune') && !JSON.stringify(r).includes('Secret'));
    // Positions that belong to another text are not trusted.
    await db.documentChunk.update({ where: { id: filing.chunks[0].id }, data: { text: `Something else entirely. ${words}` } });
    assert.match(asBoard(await get(p, b.id)).blocks[0].reason ?? '', /no longer available/);
  });
  it('checks the documents of a note again each time, and forgets the words of a deleted one in every version', async () => {
    const [p, other] = [await signUp('board'), await signUp('board')];
    const { filing } = await withUpload(p);
    const note = { id: 'b1', type: 'note' as const, by: 'COPILOT' as const, text: `The memo says "${words}"`, citations: [cite(filing.id)] };
    const board = { ...newBoard('Plants'), blocks: [note], nextBlock: 2 };
    const { id: conversationId } = await db.conversation.create({ data: { userId: p.id, title: 'c' } });
    const saved = (await insertBoard({ userId: p.id, by: 'COPILOT' }, conversationId, newBoard('Plants'), { operations: [{ op: 'addBlock', blockId: 'b1', position: 0, block: contentOf(note) }], board }))!;
    const record = (await loadBoard(p.id, { id: saved.id }))!;
    assert.equal(data(await resolveBoard(record, p.id), 'note').text, note.text);
    assert.equal((await resolveBoard(record, other.id)).blocks[0].data, null);
    asBoard(await change(p, asBoard(await get(p, saved.id)), { op: 'setTitle', title: 'Later' }));
    await filingService.deleteUpload(p.id, filing.id);
    const everything = JSON.stringify([await db.boardVersion.findMany({ where: { boardId: saved.id } }), await resolveBoard((await loadBoard(p.id, { id: saved.id }))!, p.id)]);
    for (const trace of ['Pune', 'Secret memo', filing.id]) assert.ok(!everything.includes(trace), trace);
    assert.equal(data(asBoard(await get(p, saved.id)), 'note').text, 'The memo says "Source deleted"');
  });
  it('keeps a note of ours when it is only renamed, and makes it theirs when the words change', async () => {
    const p = await signUp('board');
    const { id: conversationId } = await db.conversation.create({ data: { userId: p.id, title: 'c' } });
    const board = { ...newBoard('N'), blocks: [{ id: 'b1', type: 'note' as const, by: 'COPILOT' as const, text: 'Ours', citations: [] }], nextBlock: 2 };
    const saved = (await insertBoard({ userId: p.id, by: 'COPILOT' }, conversationId, newBoard('N'), { operations: [], board }))!;
    const renamed = asBoard(await change(p, asBoard(await get(p, saved.id)), { op: 'updateBlock', blockId: 'b1', block: { type: 'note', text: 'Ours', title: 'Read this' } }));
    assert.equal(data(renamed, 'note').by, 'COPILOT');
    assert.equal(data(asBoard(await change(p, renamed, { op: 'updateBlock', blockId: 'b1', block: { type: 'note', text: 'Changed' } })), 'note').by, 'PERSON');
  });
});

describe('a what-if on a board', () => {
  it('is worked out from the accounts in the database, and stores only what was asked', async () => {
    const p = await signUp('board');
    const b = asBoard(await change(p, await create(p, ['NSE:DOL', 'NSE:BNK', 'NSE:NONE']), add({ type: 'scenario', companyId: 'NSE:DOL', years: 2, assumptions: { revenueGrowth: 10 } })));
    const found = b.blocks[0];
    assert.ok(found.type === 'scenario' && found.data);
    const revenue = found.data.measures.find((m) => m.key === 'revenue')!;
    assert.deepEqual([found.data.currency, revenue.reported, revenue.yours], ['USD', [1000, 2000, 3000, 4000], [4400, 4840]]);
    // These accounts hold no operating profit, so there is none ahead either, and it says why.
    const profit = found.data.measures.find((m) => m.key === 'operatingProfit')!;
    assert.deepEqual([profit.yours, /do not show its operating profit/.test(profit.why.yours!)], [[null, null], true]);
    const [stored] = await db.boardVersion.findMany({ where: { boardId: b.id, version: b.version } });
    assert.deepEqual((stored.state as { blocks: object[] }).blocks, [{ id: 'b1', type: 'scenario', companyId: 'NSE:DOL', years: 2, assumptions: { revenueGrowth: 10 } }]);
    const next = asBoard(await change(p, b, { op: 'updateBlock', blockId: 'b1', block: { type: 'scenario', companyId: 'NSE:DOL', years: 1, assumptions: {} } } as BoardOperationInput));
    assert.ok(next.blocks[0].type === 'scenario');
    assert.equal(next.blocks[0].data?.measures[0].yours.length, 1);
    for (const bad of [{ years: 6, assumptions: {} }, { years: 3, assumptions: { taxRate: 80 } }, { years: 3, assumptions: { sharePrice: 5 } }, { years: 3, assumptions: { loanGrowth: 5 } }]) assert.equal((await change(p, next, add({ type: 'scenario', companyId: 'NSE:DOL', ...bad }))).status, 400, JSON.stringify(bad));
    assert.match(JSON.stringify((await change(p, next, add({ type: 'scenario', companyId: 'NSE:NONE', years: 3, assumptions: {} }))).body), /do not have the accounts/);
  });
});
