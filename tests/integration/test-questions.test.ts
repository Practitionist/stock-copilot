import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { call, closeDb, signUp, signUpStaff, type Person } from './auth.support.ts';
import { fakeDeps, getRoce, goodAnswer, mockRuntime, seedInstruments } from './ai.support.ts';
import { db } from '@/server/db';
import { addVersion, createLens } from '@/server/lenses';
import { getRun } from '@/server/admin';
import { createTestQuestion, getTestQuestion, judgeTestQuestion, listTestQuestions, runTestQuestion } from '@/server/test-questions';
import * as listRoute from '@/app/api/admin/test-questions/route';
import * as oneRoute from '@/app/api/admin/test-questions/[id]/route';
import * as runRoute from '@/app/api/admin/test-questions/[id]/run/route';

let admin: Person;
before(async () => { await seedInstruments(); await db.aiRun.updateMany({ data: { costMicroUsd: 0 } }); admin = await signUpStaff('business_admin'); });
after(closeDb);

const write = (over: object = {}) => createTestQuestion(admin.id, { question: 'Why did ROCE fall?', mustCover: 'Both years and what changed.', instrumentId: 'NSE:EXAMPLE', ...over });
const ai = (replies: Parameters<typeof mockRuntime>[0] = [getRoce, goodAnswer]) => { const mock = mockRuntime(replies); return { mock, options: { configured: true, deps: fakeDeps({ runtime: mock.runtime }) } }; };
const run = (id: string, replies?: Parameters<typeof mockRuntime>[0]) => runTestQuestion(admin.id, id, ai(replies).options);
const actions = async (id: string) => (await db.auditLog.findMany({ where: { target: `test_question:${id}` }, orderBy: { createdAt: 'asc' } })).map((a) => a.action);

describe('test questions', () => {
  it('answers with the real copilot, keeps the checked answer and links the AI run', async () => {
    const { id } = await write();
    const q = await run(id);
    assert.equal(q.answer?.outcome, 'VERIFIED');
    assert.ok(q.answer!.citations.length > 0);
    const saved = await db.aiRun.findUniqueOrThrow({ where: { id: q.runId! }, include: { steps: true } });
    assert.equal(saved.status, 'SUCCEEDED');
    assert.ok(saved.costMicroUsd > 0 && saved.steps.length > 0 && saved.finishedAt);
    // The words are on the question. The run says only which question it was for.
    assert.deepEqual(saved.input, { testQuestion: id, lens: null });
    assert.ok(!JSON.stringify(await getRun(saved.id)).includes('Why did ROCE'));
    assert.deepEqual(await actions(id), ['test_question.created', 'test_question.run']);
  });

  it('leaves no trace among customers: no conversation, board, charge or person', async () => {
    const count = () => Promise.all([db.conversation.count(), db.message.count(), db.board.count(), db.usageEntry.count(), db.aiRun.count({ where: { userId: admin.id } })]);
    const before = await count();
    await run((await write()).id);
    assert.deepEqual(await count(), before);
  });

  it('clears a verdict when a new answer replaces the one it judged, and shows what it was', async () => {
    const { id } = await write();
    const first = await run(id);
    await judgeTestQuestion(admin.id, id, { answeredAt: first.answeredAt!, verdict: 'GOOD' });
    const second = await run(id);
    assert.deepEqual([second.verdict, second.previousVerdict], [null, 'GOOD']);
    // Judging needs the answer that was read, not one that arrived meanwhile.
    await assert.rejects(judgeTestQuestion(admin.id, id, { answeredAt: first.answeredAt!, verdict: 'GOOD' }), /newer answer/);
    const worse = await judgeTestQuestion(admin.id, id, { answeredAt: second.answeredAt!, verdict: 'NEEDS_WORK', note: 'It leaves out the reason.' });
    assert.deepEqual([worse.verdict, worse.note, worse.previousVerdict], ['NEEDS_WORK', 'It leaves out the reason.', 'GOOD']);
    const third = await run(id);
    assert.deepEqual([third.verdict, third.note, third.previousVerdict, third.previousNote], [null, null, 'NEEDS_WORK', 'It leaves out the reason.']);
    // Run twice without a verdict in between: the last one given still shows.
    assert.equal((await run(id)).previousVerdict, 'NEEDS_WORK');
  });

  it('uses the newest version of a guide, live or not, but never one that breaks the rules', async () => {
    const lens = await createLens(admin.id, { slug: `t-${randomUUID().slice(0, 8)}`, title: 'Cash first', description: 'Cash before profit.', body: 'Start with cash conversion, then look at how receivable days moved.' });
    await addVersion(admin.id, lens.id, { body: 'Start with receivable days, then look at how cash conversion moved.' });
    const { id } = await write({ lensId: lens.id });
    const { mock, options } = ai();
    const q = await runTestQuestion(admin.id, id, options);
    assert.equal(q.answeredWith, 'Cash first, version 2');
    assert.ok(mock.primary.seen[0].includes('Start with receivable days'));
    await addVersion(admin.id, lens.id, { body: 'Think like Warren Buffett and end with a buy or sell verdict on it.' });
    await assert.rejects(run(id), /breaks the guide rules/);
    assert.equal((await getTestQuestion(id)).answeredWith, 'Cash first, version 2', 'the last answer stays');
  });

  it('follows the advice policy: some questions are declined, and advice never gets through', async () => {
    const declined = await run((await write({ question: 'Best intraday strategy?' })).id, () => { throw new Error('no model may be asked'); });
    assert.equal(declined.answer?.outcome, 'DECLINED');
    const advice = await run((await write()).id, (_c, p) => (/tool-result|REJECTED/.test(p) ? { json: { ...goodAnswer.json, headline: 'This is a good buy.' } } : getRoce));
    assert.ok(!JSON.stringify(advice.answer).includes('good buy'));
  });

  it('stops at the daily limit and keeps the last answer and verdict', async () => {
    const { id } = await write();
    const first = await run(id);
    await judgeTestQuestion(admin.id, id, { answeredAt: first.answeredAt!, verdict: 'GOOD' });
    const spent = await db.aiRun.create({ data: { kind: 'QUICK_ANSWER', status: 'SUCCEEDED', input: {}, costMicroUsd: 2_000_000_000 } });
    try { await assert.rejects(run(id), /limit for AI work/); } finally { await db.aiRun.delete({ where: { id: spent.id } }); }
    const q = await getTestQuestion(id);
    assert.deepEqual([q.answeredAt, q.verdict, q.running], [first.answeredAt, 'GOOD', false]);
    assert.equal(await db.aiRun.count({ where: { status: 'RUNNING', input: { path: ['testQuestion'], equals: id } } }), 0);
  });

  it('answers a question once at a time, and frees it when something breaks', async () => {
    const { id } = await write();
    const results = await Promise.allSettled([run(id), run(id)]);
    assert.deepEqual(results.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
    const broken = fakeDeps();
    broken.runtime = { run: async () => { throw new Error('boom'); } };
    await assert.rejects(runTestQuestion(admin.id, id, { configured: true, deps: broken }), /boom/);
    assert.equal((await run(id)).answer?.outcome, 'VERIFIED');
  });

  it('asks no model about a company we have nothing of, and says so', async () => {
    const { id } = await write({ instrumentId: 'NSE:NODATA', question: 'Is it lending more carefully?' }), q = await run(id, () => { throw new Error('no model may be asked'); });
    assert.equal(q.answer?.outcome, 'FACTS_ONLY');
    assert.match(q.answer!.answer.gaps.join(' '), /We hold no accounts or reports of Nodata Mills/);
    assert.doesNotMatch(JSON.stringify(q.answer), /here are the figures/);
  });
  it('gives what a customer would get when AI is not set up', async () => {
    const q = await runTestQuestion(admin.id, (await write()).id, { configured: false, deps: fakeDeps() });
    assert.equal(q.answer?.outcome, 'FACTS_ONLY');
  });

  it('outlives the account of whoever wrote it, without naming them', async () => {
    const { id } = await write();
    const row = await db.testQuestion.findUniqueOrThrow({ where: { id } });
    assert.ok(!JSON.stringify(row).includes(admin.id));
  });

  it('may be written, run, judged and deleted by business admins only', async () => {
    const { id } = await write();
    const body = { question: 'Is debt rising?', mustCover: 'Borrowings over three years.', instrumentId: 'NSE:EXAMPLE' };
    for (const who of [await signUp(), await signUpStaff('staff_engineer')]) {
      const status = async (handler: unknown, method: string, data?: object) => (await call(handler, who.browser.request('/x', method, data), { id })).status;
      assert.deepEqual([await status(listRoute.POST, 'POST', body), await status(runRoute.POST, 'POST'), await status(oneRoute.PATCH, 'PATCH', { answeredAt: new Date().toISOString(), verdict: 'GOOD' }), await status(oneRoute.DELETE, 'DELETE')], [403, 403, 403, 403]);
    }
    assert.ok((await listTestQuestions()).some((q) => q.id === id));
    const made = await call(listRoute.POST, admin.browser.request('/x', 'POST', body));
    assert.equal(made.status, 201);
    assert.equal((await call(listRoute.POST, admin.browser.request('/x', 'POST', { ...body, instrumentId: 'NSE:NOBODY' }))).status, 400);
    // "Needs work" without a reason helps nobody fix it.
    assert.equal((await call(oneRoute.PATCH, admin.browser.request('/x', 'PATCH', { answeredAt: new Date().toISOString(), verdict: 'NEEDS_WORK' }), { id })).status, 400);
    assert.equal((await call(oneRoute.DELETE, admin.browser.request('/x', 'DELETE'), { id })).status, 200);
    assert.equal(await db.testQuestion.count({ where: { id } }), 0);
    assert.deepEqual(await actions(id), ['test_question.created', 'test_question.deleted']);
  });
});
