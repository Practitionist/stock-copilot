import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Answer } from '../../../contracts/copilot.ts';
import { copilotEventSchema, type CopilotEvent } from '../../../contracts/copilot.ts';
import { contentOf } from '../../../lib/board/reduce.ts';
import { newBoard } from '../../../lib/board/rules.ts';
import { runCopilot } from '../agents/copilot.ts';
import { BANK, EXAMPLE, fakeDeps, US } from '../testing/fixtures.ts';
import { memoryBoard } from '../testing/memory-board.ts';
import { mockRuntime, type Reply } from '../testing/mock-model.ts';
import { WHAT_IF_NOTE } from '../policy/notes.ts';
import { BoardDesk } from './desk.ts';

const getRoce = { name: 'getFacts', input: { instrumentId: EXAMPLE.id, metricKeys: ['roce'], periods: 2 } };
const search = { name: 'searchFilings', input: { query: 'largest customer revenue', instrumentIds: [EXAMPLE.id] } };
const edit = (...operations: object[]) => ({ name: 'editBoard', input: { operations } });
const add = (block: object) => ({ op: 'addBlock', block });
const line = (metricKeys: string[]) => add({ type: 'chart', kind: 'line', metricKeys });
const companies = { op: 'setCompanies', companyIds: [EXAMPLE.id] };
const answer: { json: Answer } = { json: { headline: 'ROCE was 21.4% in the latest year.', headlineCitationIds: ['f1'], sections: [{ title: 'Returns and margins', blocks: [{ text: 'ROCE was 21.4%, against 23.1% a year earlier.', citationIds: ['f1', 'f2'] }] }], gaps: [], followUps: [] } };

async function run(replies: Reply[], options: { memory?: ReturnType<typeof memoryBoard>; adviceCheck?: boolean; depth?: 'quick' | 'deep'; question?: string } = {}) {
  const memory = options.memory ?? memoryBoard();
  const events: CopilotEvent[] = [];
  const desk = await BoardDesk.open(memory.port, 'Why did ROCE fall?', (e) => events.push(copilotEventSchema.parse(JSON.parse(JSON.stringify(e)))));
  const mock = mockRuntime(replies);
  const result = await runCopilot({
    allowEmbedding: false, runId: 'run-1', userId: 'user-1', question: options.question ?? 'Why did ROCE fall?', depth: options.depth ?? 'quick', instruments: [EXAMPLE], includePortfolio: false, reframe: false, history: [], lens: null, board: desk,
    signal: new AbortController().signal, onProgress: () => undefined, onStep: () => undefined,
  }, fakeDeps({ runtime: mock.runtime, adviceCheck: options.adviceCheck ?? false }));
  return { result, desk, events, memory, seen: mock.primary.seen, board: memory.open()?.board ?? null };
}

describe('the copilot and the board', () => {
  it('draws while it reads, before any words are written', async () => {
    const r = await run([{ tools: [getRoce, edit(companies, line(['roce']))] }, answer]);
    assert.equal(r.result.outcome, 'VERIFIED');
    assert.deepEqual(r.board?.blocks, [{ id: 'b1', type: 'chart', kind: 'line', metricKeys: ['roce'] }]);
    assert.deepEqual(r.events.map((e) => e.type === 'board' && [e.from, e.version, e.changes]), [[1, 2, ['Added Example', 'Added a chart of ROCE']]]);
    assert.deepEqual(r.desk.change, { boardId: 'board-1', version: 2, changes: ['Added Example', 'Added a chart of ROCE'] });
    assert.match(r.seen[0], /There is no board yet/);
    assert.match(r.seen[1], /Saved\. Added Example/);
  });
  it('tells the model what is on the board, and lets it change that', async () => {
    const start = { ...newBoard('Example', [EXAMPLE.id]), blocks: [{ id: 'b1', type: 'chart' as const, kind: 'line' as const, metricKeys: ['roce'] }], nextBlock: 2 };
    const r = await run([{ tools: [getRoce, edit({ op: 'updateBlock', blockId: 'b1', block: { type: 'compare', over: 'span', metricKeys: ['roce'] } })] }, answer], { memory: memoryBoard(start) });
    assert.match(r.seen[0], /b1 chart: line roce/);
    assert.deepEqual(r.board?.blocks.map((b) => [b.id, b.type]), [['b1', 'compare']]);
  });
  it('answers a request for the board alone with what the board did, in our words and for free', async () => {
    const start = { ...newBoard('Example', [EXAMPLE.id]), blocks: [{ id: 'b1', type: 'chart' as const, kind: 'line' as const, metricKeys: ['roce'] }], nextBlock: 2 };
    const span = { op: 'setSpan', span: { periodType: 'ANNUAL', count: 10 } };
    for (const words of [{ headline: '', headlineCitationIds: [] }, { headline: 'The board now shows 10 years, and you should buy.', headlineCitationIds: ['f1'] }]) {
      const r = await run([{ tools: [edit(span)] }, { json: { ...answer.json, ...words, sections: [] } }], { memory: memoryBoard(start) });
      assert.deepEqual([r.result.outcome, r.result.chargeable, r.result.answer.headline, r.result.answer.sections, r.seen.length], ['BOARD_EDIT', false, 'Set the board to the last 10 years.', [], 2]);
    }
    // The board was not changed, so nothing says that it was.
    const nothing = await run([{ json: { ...answer.json, headline: 'The board now shows 10 years.', headlineCitationIds: [], sections: [] } }], { memory: memoryBoard(start) });
    assert.equal(nothing.result.outcome, 'FACTS_ONLY');
    assert.doesNotMatch(JSON.stringify(nothing.result.answer), /board/);
  });
  it('says beside a what-if that it is no forecast, whatever the model writes', async () => {
    const scenario = add({ type: 'scenario', companyId: EXAMPLE.id, assumptions: { operatingMargin: 18 } });
    const r = await run([{ tools: [getRoce, edit(companies, scenario)] }, { json: { ...answer.json, headline: 'The what-if on the board uses your own assumption and is not a forecast. ROCE was 21.4% in the latest year.' } }], { question: 'What happens to ROCE if margins are 18%?' });
    assert.equal(r.result.outcome, 'VERIFIED');
    assert.equal(r.result.answer.headline, 'ROCE was 21.4% in the latest year.');
    assert.equal(r.result.answer.gaps[0], WHAT_IF_NOTE);
    assert.equal(r.seen.length, 2, 'no repair was paid for');
  });
  it('keeps that note in every fall-back, because the what-if stays on the board', async () => {
    const scenario = add({ type: 'scenario', companyId: EXAMPLE.id, assumptions: { operatingMargin: 18 } }), first = { tools: [getRoce, edit(companies, scenario)] };
    const wrong = { json: { ...answer.json, headline: 'ROCE will reach 30%.', sections: [{ title: 'Returns', blocks: [{ text: 'ROCE will reach 30%.', citationIds: ['f1'] }] }] } };
    const empty = { json: { ...answer.json, headline: '', headlineCitationIds: [], sections: [], asksForAdvice: true } };
    for (const [replies, adviceCheck, reason] of [[[first, wrong, wrong], false, 'nothing_supported'], [[first, answer, { json: { advice: true } }], true, 'advice_check'], [[first, empty], false, 'nothing_to_support'], [[first, { text: 'no json' }], false, 'ai_no_output']] as const) {
      const { result } = await run([...replies], { question: 'What happens to ROCE if margins are 18%?', adviceCheck });
      assert.deepEqual([result.outcome, result.validation.reason, result.answer.gaps.filter((g) => g === WHAT_IF_NOTE).length], ['FACTS_ONLY', reason, 1]);
      assert.notEqual(result.answer.gaps[0], WHAT_IF_NOTE, 'the reason or our advice note stays first');
    }
  });
  it('explains a refusal in plain words, accepts one correction, and then stops listening', async () => {
    const good = await run([{ tools: [getRoce, edit(companies, line(['ebitda_margin']))] }, { tools: [edit(companies, line(['roce']))] }, answer]);
    assert.match(good.seen[1], /The board was not changed.*no measure called .*ebitda_margin.*try once more/);
    assert.equal(good.board?.blocks.length, 1);
    const bad = edit(companies, line(['nim']));
    const never = await run([{ tools: [getRoce, bad] }, { tools: [bad] }, { tools: [edit(companies, line(['roce']))] }, answer]);
    assert.match(never.seen[2], /Do not try again/);
    assert.match(never.seen[3], /cannot be changed again/);
    assert.equal(never.board, null);
    assert.equal(never.desk.change, null);
    assert.equal(never.result.outcome, 'VERIFIED', 'the answer does not depend on the board');
  });
  it('has nowhere to put a number', async () => {
    const r = await run([{ tools: [getRoce, edit(companies, add({ type: 'chart', kind: 'line', metricKeys: ['roce'], values: [30, 40] }))] }, answer]);
    assert.equal(r.board, null);
    const titled = await run([{ tools: [getRoce, edit(companies, add({ type: 'chart', kind: 'line', metricKeys: ['roce'], title: 'ROCE heading to 30%' }))] }, answer]);
    assert.equal(titled.board, null);
    assert.match(titled.seen[1], /cannot hold figures or advice/);
  });
});

describe('words on the board', () => {
  const note = (text: string, citationIds: string[]) => edit(companies, add({ type: 'note', text, citationIds }));
  it('go through the same check as an answer', async () => {
    const ok = await run([{ tools: [getRoce] }, { tools: [note('ROCE was 21.4%, against 23.1% a year earlier.', ['f1', 'f2'])] }, answer]);
    const [block] = ok.board!.blocks;
    assert.ok(block.type === 'note' && block.by === 'COPILOT');
    assert.deepEqual(block.citations.map((c) => (c.type === 'fact' ? c.display : '')), ['21.4%', '23.1%']);
    for (const [text, ids] of [['ROCE will reach 30%.', ['f1']], ['ROCE was 21.4%.', ['f9']], ['ROCE was 21.4%, a strong buy.', ['f1']]] as const) {
      const r = await run([{ tools: [getRoce] }, { tools: [note(text, [...ids])] }, answer]);
      assert.equal(r.board, null, text);
      assert.match(r.seen[2], /does not match its sources/);
    }
  });
  it('are read for advice by the second model as well', async () => {
    const start = [{ tools: [getRoce] }, { tools: [note('ROCE was 21.4%, against 23.1% a year earlier.', ['f1', 'f2'])] }];
    const r = await run([...start, { json: { advice: true } }, answer, { json: { advice: false } }], { adviceCheck: true });
    assert.equal(r.board, null);
    assert.equal((await run([...start, { json: { advice: false } }, answer, { json: { advice: false } }], { adviceCheck: true })).board?.blocks.length, 1);
  });
  it('are quoted from passages of this run only, by position', async () => {
    const quotes = (q: object) => edit(companies, add({ type: 'quotes', quotes: [q] }));
    const r = await run([{ tools: [getRoce, search] }, { tools: [quotes({ id: 'p1' })] }, answer]);
    const [block] = r.board!.blocks;
    assert.ok(block.type === 'quotes');
    assert.ok(!JSON.stringify(contentOf(block)).includes('customer'));
    for (const q of [{ id: 'p7' }, { id: 'p1', words: 'our largest customer left' }]) assert.equal((await run([{ tools: [getRoce, search] }, { tools: [quotes(q)] }, answer])).board, null);
  });
});

describe('one board, several hands', () => {
  const one = { ...newBoard('Example', [EXAMPLE.id]), nextBlock: 1 };
  const op = { op: 'addBlock' as const, block: { type: 'chart' as const, kind: 'bars' as const, metricKeys: ['revenue'] } };
  it('puts the change on top of what the person did meanwhile', async () => {
    const memory = memoryBoard(one);
    const desk = await BoardDesk.open(memory.port, '', () => undefined);
    memory.interfere({ ...one, title: 'Mine', companyIds: [EXAMPLE.id, BANK.id] });
    assert.ok((await desk.apply([op])).ok);
    assert.deepEqual([memory.open()?.board.title, memory.open()?.board.blocks.length, memory.open()?.version], ['Mine', 1, 3]);
  });
  it('checks again: what was fine before can be wrong now', async () => {
    const memory = memoryBoard(one);
    const desk = await BoardDesk.open(memory.port, '', () => undefined);
    memory.interfere({ ...one, companyIds: [EXAMPLE.id, US.id] });
    const r = await desk.apply([op]);
    assert.match(JSON.stringify(r), /cannot share one axis/);
  });
  it('writes nothing once the run was stopped', async () => {
    const memory = memoryBoard(one);
    const desk = await BoardDesk.open(memory.port, '', () => undefined);
    memory.stop();
    const r = await desk.apply([op]);
    assert.ok(!r.ok && r.final);
    assert.deepEqual([memory.versions.length, desk.change], [1, null]);
  });
});
