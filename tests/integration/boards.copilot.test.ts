import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { closeDb, type Person } from './auth.support.ts';
import { ask, debits, fakeDeps, getRoce, goodAnswer, investor, mockRuntime, question, seedInstruments } from './ai.support.ts';
import type { AskRequest, CopilotEvent, MessageContent } from '@/contracts';
import { cancelOwnRun, deleteConversation, getOwnRun } from '@/server/ai';
import { getBoardOfConversation, removeBoard } from '@/server/boards';
import { changesOfRun } from '@/server/boards/store';
import { changeBoard } from '@/server/boards';
import { db } from '@/server/db';

before(async () => {
  await seedInstruments();
  await db.aiRun.updateMany({ data: { costMicroUsd: 0 } });
  // Figures that agree with the made-up market the copilot reads in these tests.
  for (const [key, value] of [['roce', 21.4], ['operating_margin', 14.2], ['revenue', 5.2e10], ['net_income', 5.1e9]] as const) {
    await db.metricValue.deleteMany({ where: { instrumentId: 'NSE:EXAMPLE', key } });
    await db.metricValue.create({ data: { instrumentId: 'NSE:EXAMPLE', key, value, status: 'OK', periodType: 'ANNUAL', periodEnd: new Date('2026-03-31'), formulaVersion: 't@1', isLatest: true, inputs: { licence: 'TEST', source: 'test-fixture', sourceUrl: null, asOf: '2026-03-31', currency: 'INR' } } });
  }
});
after(closeDb);

type Answered = Extract<MessageContent, { type: 'answer' }>;
const edit = (...operations: object[]) => ({ tools: [...getRoce.tools, { name: 'editBoard', input: { operations } }] });
const drawRoce = edit({ op: 'setCompanies', companyIds: ['NSE:EXAMPLE'] }, { op: 'addBlock', block: { type: 'chart', kind: 'line', metricKeys: ['roce'] } });
const withModel = (...replies: unknown[]) => fakeDeps({ runtime: mockRuntime(replies as never).runtime });
const boardEvents = (events: CopilotEvent[]) => events.filter((e) => e.type === 'board');
const boardOf = async (p: Person, conversationId: string) => (await getBoardOfConversation(p.id, conversationId))!;
/** Without a key, as the site runs before one is set. */
const plain = (p: Person, text: string, over: Partial<AskRequest> = {}) => ask(p.id, question({ question: text, ...over }), { configured: false });

describe('a question with a model', () => {
  it('draws before the answer is there, and ties the change to it', async () => {
    const p = await investor();
    const r = await ask(p.id, question(), { deps: withModel(drawRoce, goodAnswer) });
    assert.deepEqual(r.events.map((e) => e.type).filter((t) => t !== 'progress'), ['started', 'board', 'done']);
    const board = await boardOf(p, r.conversationId);
    assert.deepEqual(board.blocks.map((b) => b.type), ['chart']);
    assert.deepEqual((r.message as Answered).board, { boardId: board.id, version: 2, changes: ['Added Example Industries', 'Added a chart of ROCE'] });
    assert.deepEqual(await debits(r.runId), { DEBIT: -1 });
    const [v] = await db.boardVersion.findMany({ where: { runId: r.runId, version: 2 } });
    assert.deepEqual([v.by, v.parent], ['COPILOT', 1]);
  });
  it('makes the change once, however often the request is repeated, and sends it again to whoever reconnects', async () => {
    const p = await investor();
    const q = question();
    const all = await Promise.all([1, 2, 3].map(() => ask(p.id, q, { deps: withModel(drawRoce, goodAnswer) })));
    const later = await ask(p.id, q, { deps: fakeDeps() }); // its runtime throws if used
    assert.equal(await db.board.count({ where: { userId: p.id } }), 1);
    const board = await boardOf(p, later.conversationId);
    assert.deepEqual([board.version, board.blocks.length], [2, 1]);
    const [first] = boardEvents(all.find((r) => boardEvents(r.events).length)!.events);
    for (const r of [...all, later]) assert.deepEqual(boardEvents(r.events), [first]);
    assert.ok(later.events.findIndex((e) => e.type === 'board') < later.events.findIndex((e) => e.type === 'done'));
  });
  it('still gives the answer to whoever reconnects when a change of the board can no longer be read', async () => {
    const p = await investor(), q = question(), first = await ask(p.id, q, { deps: withModel(drawRoce, goodAnswer) });
    await db.boardVersion.updateMany({ where: { runId: first.runId }, data: { operations: [{ op: 'fromAnotherRelease' }] } });
    const again = await ask(p.id, q, { deps: fakeDeps() });
    assert.equal(again.events.at(-1)?.type, 'done');
  });
  it('keeps what was drawn when the answer is stopped, and says so', async () => {
    const p = await investor();
    let runId = '';
    let stop: Promise<unknown> | null = null;
    const deps = withModel(drawRoce, drawRoce, goodAnswer);
    const { getMetrics } = deps.market;
    // The model looks something up again after drawing. That waits until the stop is through: left to chance, the made-up
    // model could finish first, and then the whole answer is rightly kept.
    deps.market = { ...deps.market, getMetrics: async (...a) => { await stop; return getMetrics(...a); } };
    const r = await ask(p.id, question(), {
      deps, onEvent: (e) => { if (e.type === 'started') runId = e.runId; if (e.type === 'board') stop ??= cancelOwnRun(p.id, runId); },
    });
    const stopped = (await getOwnRun(p.id, r.runId)).message;
    assert.ok(stopped?.type === 'error');
    assert.match(stopped.message, /was stopped.*did not use your allowance.*already made to the board were kept/);
    assert.equal((await boardOf(p, r.conversationId)).blocks.length, 1);
    const saved = await db.message.findFirstOrThrow({ where: { runId: r.runId, role: 'assistant' } });
    assert.deepEqual(saved.content, stopped);
  });
  /** Runs `meanwhile` after the board was opened and before the model changes it. */
  function interrupted(meanwhile: () => Promise<unknown>) {
    let work: Promise<unknown> | null = null;
    const deps = withModel(getRoce, { tools: drawRoce.tools.slice(1) }, goodAnswer);
    const { getMetrics } = deps.market;
    deps.market = { ...deps.market, getMetrics: async (...a) => { await work; return getMetrics(...a); } };
    return { deps, onEvent: (e: CopilotEvent) => { if (e.type === 'progress') work ??= meanwhile(); } };
  }
  it('writes nothing after the stop', async () => {
    const p = await investor();
    const r = await ask(p.id, question(), interrupted(async () => cancelOwnRun(p.id, (await db.aiRun.findFirstOrThrow({ where: { userId: p.id } })).id)));
    assert.deepEqual([await db.board.count({ where: { userId: p.id } }), boardEvents(r.events).length], [0, 0]);
    const stopped = (await getOwnRun(p.id, r.runId)).message;
    assert.ok(stopped?.type === 'error' && !stopped.message.includes('board'));
  });
  it('does not bring back a board the person deleted meanwhile', async () => {
    const p = await investor();
    const first = await ask(p.id, question(), { deps: withModel(drawRoce, goodAnswer) });
    const { id } = await boardOf(p, first.conversationId);
    const second = await ask(p.id, question({ conversationId: first.conversationId }), interrupted(() => removeBoard(p.id, id)));
    assert.equal((second.message as Answered).outcome, 'VERIFIED');
    assert.equal(await db.board.count({ where: { userId: p.id } }), 0);
  });
});

describe('a model that answers and leaves the board as it was', () => {
  const types = async (p: Person, id: string) => (await getBoardOfConversation(p.id, id))?.blocks.map((b) => b.type) ?? null;
  it('gets a board drawn by rules for a question about figures, and says what was added', async () => {
    const p = await investor(), r = await ask(p.id, question({ question: 'What was the ROCE?' }), { deps: withModel(getRoce, goodAnswer) }), m = r.message as Answered;
    assert.equal(m.outcome, 'VERIFIED');
    assert.deepEqual(await types(p, r.conversationId), ['tiles', 'chart']);
    assert.ok(m.board!.changes.includes('Added Example Industries') && m.board!.changes.some((c) => /chart of ROCE/.test(c)), m.board!.changes.join(' | '));
    assert.deepEqual(r.events.map((e) => e.type).filter((t) => t !== 'progress'), ['started', 'board', 'done']);
    assert.deepEqual(await debits(r.runId), { DEBIT: -1 });
  });
  it('gets none for a document, a meaning, a question for advice or a wish for no change', async () => {
    const p = await investor();
    for (const text of ['What does the annual report say about ROCE?', 'What does ROCE mean here?', 'Should I buy it with this ROCE?', 'What was the ROCE? No charts please.']) {
      const r = await ask(p.id, question({ question: text }), { deps: withModel(getRoce, goodAnswer) });
      assert.notEqual((r.message as Answered).outcome, 'FACTS_ONLY', text);
      assert.equal(await types(p, r.conversationId), null, text);
      assert.equal((r.message as Answered).board, undefined, text);
    }
  });
  it('gets the what-if of the question, or none when an input is missing', async () => {
    const p = await investor(), run = (text: string) => ask(p.id, question({ question: text }), { deps: withModel(getRoce, goodAnswer) });
    const r = await run('Agar iski sales 10% badhe aur margin 15% ho jaye toh ROCE ka kya hoga?'), board = await boardOf(p, r.conversationId);
    assert.deepEqual(board.board.blocks.map((b) => b.type === 'scenario' && b.assumptions), [{ revenueGrowth: 10, operatingMargin: 15 }]);
    assert.match((r.message as Answered).answer.gaps[0], /not a forecast/);
    const half = await run('Agar iski sales badhe aur margin 15% ho jaye toh ROCE ka kya hoga?');
    assert.equal(await types(p, half.conversationId), null);
    assert.ok(!(half.message as Answered).answer.gaps.some((g) => /forecast/.test(g)));
  });
});

describe('a question without a model', () => {
  it('gets a board built by rules, from the same figures', async () => {
    const p = await investor();
    const r = await plain(p, 'Why did ROCE fall at Example Industries?', { instrumentIds: [] });
    assert.equal((r.message as Answered).outcome, 'FACTS_ONLY');
    const board = await boardOf(p, r.conversationId);
    assert.equal(board.title, 'Example Industries: ROCE');
    const chart = board.blocks.find((b) => b.type === 'chart');
    assert.ok(chart?.type === 'chart');
    assert.deepEqual(chart.data?.series.map((s) => [s.metricKey, s.values]), [['roce', [21.4]]]);
    assert.equal((r.message as Answered).board?.version, board.version);
    assert.deepEqual(await debits(r.runId), {});
  });
  it('is about the company that was picked and the one that was typed', async () => {
    const p = await investor();
    const r = await plain(p, 'Compare it with Example Bank', { instrumentIds: ['NSE:EXAMPLE'] });
    assert.deepEqual((await boardOf(p, r.conversationId)).board.companyIds, ['NSE:EXAMPLE', 'NSE:EXBANK']);
  });
  it('takes ten companies and says who is left out, and names those without accounts', async () => {
    const p = await investor(), names = ['Una', 'Dua', 'Tria', 'Quadra', 'Penta', 'Hexa', 'Septa', 'Octa', 'Nona'], idOf = (n: string) => `NSE:${n.toUpperCase()}Z`;
    for (const n of names) await db.instrument.upsert({ where: { id: idOf(n) }, create: { id: idOf(n), exchange: 'NSE', symbol: `${n.toUpperCase()}Z`, name: `${n}zed Works Limited`, country: 'IN', currency: 'INR', entityType: 'GENERAL', coverage: false }, update: {} });
    const base = fakeDeps(), made = names.map((n) => ({ id: idOf(n), exchange: 'NSE', symbol: `${n.toUpperCase()}Z`, name: `${n}zed Works Limited`, country: 'IN' as const, currency: 'INR' as const, entityType: 'GENERAL' as const, sector: null, coverage: false }));
    const deps = fakeDeps({ market: { ...base.market, searchInstruments: async (q, o) => [...await base.market.searchInstruments(q, o), ...made.filter((i) => i.name.toLowerCase().startsWith(q.toLowerCase()))] } });
    const say = (text: string) => ask(p.id, question({ question: text, instrumentIds: [] }), { configured: false, deps });
    const r = await say(`Compare Example Industries, Example Bank, ${names.slice(0, -1).map((n) => `${n}zed Works`).join(', ')} and Nonazed Works`);
    const message = r.message as Answered;
    assert.deepEqual((await boardOf(p, r.conversationId)).board.companyIds, ['NSE:EXAMPLE', 'NSE:EXBANK', ...names.slice(0, 8).map(idOf)]);
    assert.ok(message.answer.gaps.includes('You named 11 companies. A board holds up to 10, so Nonazed Works is left out.'), JSON.stringify(message.answer.gaps));
    assert.deepEqual(message.uncovered?.map((c) => c.name), names.slice(0, 8).map((n) => `${n}zed Works`));
    const one = (await say('What are the margins of Unazed Works?')).message as Answered;
    assert.deepEqual(one.uncovered, [{ id: 'NSE:UNAZ', name: 'Unazed Works' }]);
  });
  it('follows plain orders without a model and without using the allowance, also when there is a key', async () => {
    const p = await investor();
    const { conversationId } = await plain(p, 'Why did ROCE fall?');
    const say = async (text: string) => { const r = await ask(p.id, question({ question: text, conversationId, instrumentIds: [] }), { deps: fakeDeps() }); assert.equal((r.message as Answered).outcome, 'BOARD_EDIT', text); assert.deepEqual(await debits(r.runId), {}); return (r.message as Answered); };
    const added = await say('add Example Bank');
    assert.equal(added.answer.headline, 'Added Example Bank.');
    assert.deepEqual((await boardOf(p, conversationId)).board.companyIds, ['NSE:EXAMPLE', 'NSE:EXBANK']);
    await say('show 10 years');
    assert.deepEqual((await boardOf(p, conversationId)).board.span, { periodType: 'ANNUAL', count: 10 });
    await say('make it a table');
    const before = await boardOf(p, conversationId);
    assert.ok(before.blocks.some((b) => b.type === 'compare'));
    assert.match((await say('undo')).answer.headline, /was undone/);
    assert.ok(!(await boardOf(p, conversationId)).blocks.some((b) => b.type === 'compare'));
    assert.equal((await say('redo')).board?.version, before.version);
    await say('remove Example Bank');
    assert.match((await say('remove Example Bank')).answer.headline, /is not on the board/);
  });
  it('undoes once, even when the request is repeated', async () => {
    const p = await investor();
    const { conversationId } = await plain(p, 'Why did ROCE fall?');
    await plain(p, 'show 10 years', { conversationId, instrumentIds: [] });
    const q = question({ question: 'undo', conversationId, instrumentIds: [] });
    await ask(p.id, q, { configured: false });
    await ask(p.id, q, { configured: false });
    const board = await boardOf(p, conversationId);
    assert.deepEqual([board.version, board.board.span.count], [2, 8]);
  });
  it('keeps the changes of the person and of the copilot in one history', async () => {
    const p = await investor();
    const r = await plain(p, 'Why did ROCE fall?');
    const board = await boardOf(p, r.conversationId);
    await changeBoard(p.id, board.id, { expectedVersion: board.version, operations: [{ op: 'setTitle', title: 'Mine' }] });
    await plain(p, 'What about the operating margin?', { conversationId: r.conversationId, instrumentIds: [] });
    const now = await boardOf(p, r.conversationId);
    assert.equal(now.title, 'Mine');
    assert.deepEqual((await db.boardVersion.findMany({ where: { boardId: board.id }, orderBy: { version: 'asc' } })).map((v) => v.by), ['COPILOT', 'COPILOT', 'PERSON', 'COPILOT']);
    assert.ok(now.blocks.length > board.blocks.length);
  });
});

describe('whose changes they are', () => {
  it('are read back only by the owner of the run, and go with the conversation', async () => {
    const [p, other] = [await investor(), await investor()];
    const r = await ask(p.id, question(), { deps: withModel(drawRoce, goodAnswer) });
    assert.equal((await changesOfRun(p.id, r.runId)).length, 1);
    assert.equal((await changesOfRun(other.id, r.runId)).length, 0);
    assert.equal(await getBoardOfConversation(other.id, r.conversationId), null);
    await deleteConversation(p.id, r.conversationId);
    assert.equal(await db.board.count({ where: { userId: p.id } }), 0);
  });
});
