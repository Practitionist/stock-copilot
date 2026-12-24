import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { call, closeDb, seedCatalogue, signUp, type Person } from './auth.support.ts';
import { clearMarket, makeFiling, makeInstrument, makeMetric, statementItems } from '../fixtures/market/factories.ts';
import type { Board, BoardBlock, BoardOperationInput, ResolvedBoard, ShareView } from '@/contracts';
import * as boards from '@/app/api/boards/route';
import * as operations from '@/app/api/boards/[id]/operations/route';
import * as share from '@/app/api/boards/[id]/share/route';
import * as shared from '@/app/api/shared/route';
import { newBoard } from '@/lib/board/rules';
import { getBoardOfConversation } from '@/server/boards';
import { openShared } from '@/server/boards/share';
import { insertBoard } from '@/server/boards/store';
import { db } from '@/server/db';

const ID = 'NSE:SHR';
before(async () => {
  await seedCatalogue();
  await clearMarket();
  await makeInstrument({ id: ID, name: 'Shared Mills Limited', country: 'IN', coverage: true });
  for (const [i, y] of [2026, 2025, 2024, 2023].entries()) {
    await makeMetric(ID, 'operating_margin', 20 - i, { isLatest: i === 0, periodEnd: `${y}-03-31` });
    await db.statementPeriod.create({ data: { instrumentId: ID, basis: 'CONSOLIDATED', periodType: 'ANNUAL', periodEnd: new Date(`${y}-03-31`), fiscalLabel: `FY${y}`, currency: 'INR', source: 'fixture', licence: 'TEST', items: statementItems({ revenue: 1000 / 1.1 ** i, ebit: 200 / 1.1 ** i, pretaxIncome: 210 / 1.1 ** i, taxExpense: 52.5 / 1.1 ** i, netIncome: 157.5 / 1.1 ** i, capex: 50, depreciation: 30, receivables: 80, inventory: 20, operatingCashFlow: 190 }) } });
  }
});
after(closeDb);

const add = (block: object): BoardOperationInput => ({ op: 'addBlock', block }) as BoardOperationInput;
async function board(p: Person, ...ops: BoardOperationInput[]): Promise<ResolvedBoard> {
  const made = (await call(boards.POST, p.browser.request('/api/boards', 'POST', { companyIds: [ID] }))).body as unknown as ResolvedBoard;
  return change(p, made, add({ type: 'chart', kind: 'line', metricKeys: ['operating_margin'], title: 'My 30 shares of Shared Mills' }), ...ops);
}
async function change(p: Person, b: ResolvedBoard, ...ops: BoardOperationInput[]): Promise<ResolvedBoard> {
  const r = await call(operations.POST, p.browser.request('/api/boards/x', 'POST', { expectedVersion: b.version, operations: ops }), { id: b.id });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body as unknown as ResolvedBoard;
}
const look = (p: Person, id: string) => call(share.GET, p.browser.request('/api/boards/x/share'), { id });
const on = (p: Person, id: string, body: object) => call(share.POST, p.browser.request('/api/boards/x/share', 'POST', body), { id });
const off = (p: Person, id: string) => call(share.DELETE, p.browser.request('/api/boards/x/share', 'DELETE'), { id });
type Made = ShareView & { path: string | null };
async function link(p: Person, b: ResolvedBoard, over: object = {}): Promise<{ token: string; made: Made }> {
  const r = await on(p, b.id, { expectedVersion: b.version, ...over });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const made = r.body as unknown as Made;
  return { made, token: made.path?.slice('/s/'.length) ?? '' };
}

describe('a link', () => {
  it('opens without a sign-in and shows the figures, their source and nothing about the owner', async () => {
    const p = await signUp('sharer');
    const b = await board(p, add({ type: 'scenario', companyId: ID, years: 2, assumptions: { operatingMargin: 18 } }));
    const { token, made } = await link(p, b);
    assert.match(token, /^[\w-]{43}$/);
    const seen = await openShared(token);
    assert.deepEqual(seen?.blocks.map((x) => [x.type, x.heading]), [['chart', 'Operating margin (EBIT): Shared Mills'], ['scenario', 'What if: Shared Mills']]);
    assert.equal(seen?.title, 'Shared Mills');
    const chart = seen!.blocks[0], whatIf = seen!.blocks[1];
    assert.ok(chart.type === 'chart' && whatIf.type === 'scenario');
    assert.deepEqual(chart.data?.series[0].values, [17, 18, 19, 20]);
    // 1000 x 1.1 x 18%.
    assert.equal(whatIf.data?.measures.find((m) => m.key === 'operatingProfit')?.yours[0], 198);
    const text = JSON.stringify(seen);
    for (const secret of [p.id, p.email, b.id, b.conversationId, 'My 30 shares']) assert.ok(!text.includes(secret), secret);
    // Only a fingerprint of the address is stored, and it is not in the download either.
    const row = JSON.stringify(await db.boardShare.findUniqueOrThrow({ where: { boardId: b.id } }));
    assert.ok(!row.includes(token) && !JSON.stringify((await look(p, b.id)).body).includes(token));
    assert.equal(made.link?.version, b.version);
  });
  it('keeps showing the version the owner chose', async () => {
    const p = await signUp('sharer');
    const b = await board(p);
    const { token } = await link(p, b);
    const later = await change(p, b, add({ type: 'redFlags' }));
    assert.equal((await openShared(token))?.blocks.length, 1);
    const stale = await on(p, b.id, { expectedVersion: b.version });
    assert.equal(stale.status, 409);
    // The owner can move the same address to the new version.
    const moved = await link(p, later, { keepAddress: true });
    assert.equal(moved.made.path, null);
    assert.equal((await openShared(token))?.blocks.length, 2);
  });
  it('stops when it is switched off, and a new one has a new address', async () => {
    const p = await signUp('sharer');
    const b = await board(p);
    const first = await link(p, b);
    assert.equal((await off(p, b.id)).status, 204);
    assert.equal(await openShared(first.token), null);
    assert.equal(((await look(p, b.id)).body as unknown as ShareView).link, null);
    const second = await link(p, b);
    assert.notEqual(first.token, second.token);
    assert.equal(await openShared(first.token), null);
    assert.ok(await openShared(second.token));
    // Making another also ends the one before.
    const third = await link(p, b);
    assert.deepEqual([await openShared(second.token), (await openShared(third.token))?.blocks.length], [null, 1]);
  });
  it('ends on its date', async () => {
    const p = await signUp('sharer');
    const b = await board(p);
    const { token, made } = await link(p, b, { days: 7 });
    assert.ok(Math.abs(Date.parse(made.link!.expiresAt!) - Date.now() - 7 * 86_400_000) < 60_000);
    assert.ok(await openShared(token));
    await db.boardShare.update({ where: { boardId: b.id }, data: { expiresAt: new Date(Date.now() - 1) } });
    assert.equal(await openShared(token), null);
    assert.equal(((await look(p, b.id)).body as unknown as ShareView).link?.expired, true);
    assert.equal((await on(p, b.id, { expectedVersion: b.version, keepAddress: true })).status, 409);
  });
  it('belongs to the owner of the board', async () => {
    const [p, other] = [await signUp('sharer'), await signUp('stranger')];
    const b = await board(p);
    const { token } = await link(p, b);
    assert.deepEqual([(await look(other, b.id)).status, (await on(other, b.id, { expectedVersion: b.version })).status, (await off(other, b.id)).status], [404, 404, 404]);
    assert.ok(await openShared(token));
    for (const wrong of ['', 'x', `${token}x`, token.toLowerCase(), '../../etc']) assert.equal(await openShared(wrong), null);
    await db.user.delete({ where: { id: p.id } });
    assert.equal(await openShared(token), null);
  });
  it('has nothing to show for an empty board', async () => {
    const p = await signUp('sharer');
    const b = (await call(boards.POST, p.browser.request('/api/boards', 'POST', { companyIds: [ID] }))).body as unknown as ResolvedBoard;
    assert.match(JSON.stringify((await on(p, b.id, { expectedVersion: b.version })).body), /empty/);
  });
});

describe('what stays private', () => {
  const SECRET = 'The secret plant opens in Pune next spring.';
  const cite = (filingId: string, licence: 'USER' | 'PUBLIC' | 'TEST', type: 'passage' | 'fact' = 'passage') => (type === 'passage' ? { type, id: 'p1', filingId, filingTitle: 'Private memo', page: 1, section: null, quote: SECRET, provenance: { source: 'upload', sourceUrl: null, asOf: '2026-01-01', licence } }
    : { type, id: 'f1', label: 'Shared Mills: share of your holdings by value', display: '42%', formulaVersion: null, provenance: { source: 'your saved work', sourceUrl: null, asOf: '2026-01-01', licence } });
  /** A board as the copilot leaves it, which a browser could not send. */
  async function made(p: Person, blocks: object[]): Promise<ResolvedBoard> {
    const conversation = await db.conversation.create({ data: { userId: p.id, title: `CHATWORDS ${SECRET}` } });
    const state = { ...newBoard(`CHATWORDS ${SECRET}`, [ID]), blocks: blocks.map((b, i) => ({ id: `b${i + 1}`, ...b })) as BoardBlock[], nextBlock: blocks.length + 1 } satisfies Board;
    await insertBoard({ userId: p.id, by: 'COPILOT' }, conversation.id, newBoard(''), { operations: [], board: state });
    return (await getBoardOfConversation(p.id, conversation.id))!;
  }
  const note = (text: string, by: 'COPILOT' | 'PERSON', citations: object[]) => ({ type: 'note', text, by, citations });

  it('leaves out uploads, holdings, own notes and the chat, tells the owner first, and never shows them', async () => {
    const p = await signUp('sharer');
    const upload = await makeFiling(ID, [{ text: SECRET, page: 1 }], { ownerUserId: p.id, licence: 'USER', title: 'Private memo' });
    const report = await makeFiling(ID, [{ text: 'The company opened a plant this year.', page: 4 }]);
    const chunk = async (filingId: string) => (await db.documentChunk.findFirstOrThrow({ where: { filingId } })).id;
    const passage = async (filingId: string, text: string) => ({ chunkId: await chunk(filingId), from: 0, to: text.length, of: text.length });
    const b = await made(p, [
      { type: 'chart', kind: 'line', metricKeys: ['operating_margin'] },
      { type: 'quotes', passages: [await passage(upload.id, SECRET)] },
      { type: 'quotes', passages: [await passage(report.id, 'The company opened a plant this year.')] },
      note(`From the memo: ${SECRET}`, 'COPILOT', [cite(upload.id, 'USER')]),
      note('It is 42% of what you own.', 'COPILOT', [cite('', 'USER', 'fact')]),
      note('Your holdings lean on this company.', 'COPILOT', []),
      note(`Mine: ${SECRET}`, 'PERSON', []),
      note('A plant opened this year.', 'COPILOT', [{ ...cite(report.id, 'TEST'), quote: 'The company opened a plant this year.', filingTitle: 'Test report' }]),
      note('Mislabelled source.', 'COPILOT', [cite(upload.id, 'PUBLIC')]),
    ]);
    const view = (await look(p, b.id)).body as unknown as ShareView;
    assert.deepEqual(view.shown.map((x) => x.blockId), ['b1', 'b3', 'b8']);
    assert.deepEqual(view.leftOut.map((x) => x.blockId), ['b2', 'b4', 'b5', 'b6', 'b7', 'b9']);
    for (const x of view.leftOut) assert.ok(x.why.length > 10);

    // Not told, or told only part of it: nothing is shared.
    for (const leftOut of [[], ['b2']]) {
      const r = await on(p, b.id, { expectedVersion: b.version, leftOut });
      assert.equal(r.status, 409);
      assert.equal(await db.boardShare.count({ where: { boardId: b.id } }), 0);
    }
    const { token } = await link(p, b, { leftOut: view.leftOut.map((x) => x.blockId) });
    const seen = JSON.stringify(await openShared(token));
    const stored = JSON.stringify(await db.boardShare.findUniqueOrThrow({ where: { boardId: b.id } }));
    for (const text of [seen, stored]) for (const secret of [SECRET, 'secret plant', 'Private memo', 'CHATWORDS', '42%', upload.id, p.id, '"USER"']) assert.ok(!text.includes(secret), secret);
    assert.match(seen, /The company opened a plant this year/);

    // The copy in someone else's account holds no more than the page did.
    const reader = await signUp('reader');
    const copy = await call(shared.POST, reader.browser.request('/api/shared', 'POST', { token }));
    assert.equal(copy.status, 201);
    const mine = await getBoardOfConversation(reader.id, (copy.body as { conversationId: string }).conversationId);
    assert.deepEqual(mine?.blocks.map((x) => x.id), ['b1', 'b3', 'b8']);
    assert.ok(!JSON.stringify(mine).includes('secret plant'));
    // Two accounts, two boards.
    await change(reader, mine!, { op: 'removeBlock', blockId: 'b1' });
    assert.equal((await openShared(token))?.blocks.length, 3);
  });
  it('never reads a row marked as read from an upload, even one that was added to the shared accounts after the link was made', async () => {
    const p = await signUp('sharer');
    const b = await board(p, add({ type: 'statements', companyId: ID, statement: 'income' }));
    const { token } = await link(p, b);
    assert.equal((await openShared(token))?.blocks.length, 2);
    const row = await db.statementPeriod.create({ data: { instrumentId: ID, basis: 'CONSOLIDATED', periodType: 'ANNUAL', periodEnd: new Date('2027-03-31'), fiscalLabel: 'FY2027', currency: 'INR', items: statementItems({ revenue: 987654 }), source: 'upload', licence: 'USER' } });
    try {
      const seen = await openShared(token);
      assert.deepEqual(seen?.blocks.map((x) => x.type), ['chart', 'statements']);
      assert.ok(!JSON.stringify(seen).includes('987654'));
      // Nor does the owner get it this way: a person's own figures come only from their confirmed report.
      assert.ok(!JSON.stringify(await getBoardOfConversation(p.id, b.conversationId)).includes('987654'));
    } finally { await db.statementPeriod.delete({ where: { id: row.id } }); }
  });
  it('dates a copilot note, and drops it when a figure it cites has changed', async () => {
    const p = await signUp('sharer');
    const at = '2026-12-01T10:00:00.000Z';
    const fact = (value: number, basis = true) => ({ type: 'fact', id: 'f1', label: 'Shared Mills: Operating margin', display: `${value}%`, formulaVersion: 'test@1', provenance: { source: 'fixture', sourceUrl: null, asOf: '2025-03-31', licence: 'TEST' }, ...(basis ? { basis: [{ instrumentId: ID, metricKey: 'operating_margin', periodType: 'ANNUAL', periodEnd: '2025-03-31', value }] } : {}) });
    const b = await made(p, [{ type: 'chart', kind: 'line', metricKeys: ['operating_margin'] }, { ...note('The margin was 19%.', 'COPILOT', [fact(19)]), at }, note('It was 12% once.', 'COPILOT', [fact(12)]), note('Nobody can check this.', 'COPILOT', [fact(19, false)])]);
    const view = (await look(p, b.id)).body as unknown as ShareView;
    assert.deepEqual([view.shown.map((x) => x.blockId), view.leftOut.map((x) => x.blockId)], [['b1', 'b2'], ['b3', 'b4']]);
    assert.match(view.leftOut[0].why, /has changed since it was written/);
    const { token } = await link(p, b, { leftOut: ['b3', 'b4'] });
    const seen = (await openShared(token))!.blocks[1];
    assert.ok(seen.type === 'note');
    assert.equal(seen.data?.at, at);
    const where = { instrumentId: ID, key: 'operating_margin', periodEnd: new Date('2025-03-31') };
    await db.metricValue.updateMany({ where, data: { value: 18.5 } });
    try {
      assert.deepEqual((await openShared(token))?.blocks.map((x) => x.id), ['b1']);
      const reader = await signUp('reader');
      const copy = await call(shared.POST, reader.browser.request('/api/shared', 'POST', { token }));
      assert.equal((await getBoardOfConversation(reader.id, (copy.body as { conversationId: string }).conversationId))?.blocks.length, 1);
    } finally { await db.metricValue.updateMany({ where, data: { value: 19 } }); }
    assert.equal((await openShared(token))?.blocks.length, 2);
  });
  it('shares nothing when everything is private', async () => {
    const p = await signUp('sharer');
    const b = await made(p, [note('Only mine', 'PERSON', [])]);
    const r = await on(p, b.id, { expectedVersion: b.version, leftOut: ['b1'] });
    assert.equal(r.status, 400);
    assert.match(JSON.stringify(r.body), /private to you/);
  });
  it('copies only for people who are signed in', async () => {
    const { Browser } = await import('./auth.support.ts');
    assert.equal((await call(shared.POST, new Browser().request('/api/shared', 'POST', { token: 'x'.repeat(43) }))).status, 401);
    const p = await signUp('reader');
    assert.equal((await call(shared.POST, p.browser.request('/api/shared', 'POST', { token: 'x'.repeat(43) }))).status, 404);
  });
});
