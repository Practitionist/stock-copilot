import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { call, closeDb, signUpStaff, type Person } from './auth.support.ts';
import { ask, fakeDeps, getRoce, goodAnswer, investor, mockRuntime, question, seedInstruments } from './ai.support.ts';
import { db } from '@/server/db';
import { getConversation } from '@/server/ai';
import { activateVersion, addVersion, createLens, deactivateLens, getLensForAdmin, listActiveLenses, testVersion, type LensDetail } from '@/server/lenses';
import { createTestQuestion } from '@/server/test-questions';
import * as lensesRoute from '@/app/api/lenses/route';
import * as lensRoute from '@/app/api/lenses/[id]/route';
import * as activateRoute from '@/app/api/lenses/[id]/versions/[versionId]/activate/route';

let admin: Person;
before(async () => { await seedInstruments(); admin = await signUpStaff('business_admin'); });
after(closeDb);
const BODY = 'Start with cash conversion and receivable days, then look at how debt changed over three years.';
const create = (body = BODY) => createLens(admin.id, { slug: `lens-${randomUUID().slice(0, 8)}`, title: 'Cash first', description: 'Does profit arrive as cash?', body });
const latest = (l: LensDetail) => l.versions[0];

describe('lens releases', () => {
  it('goes from draft to live only after passing, and rolls back', async () => {
    let l = await create();
    assert.equal(latest(l).status, 'DRAFT');
    await assert.rejects(activateVersion(admin.id, l.id, latest(l).id, 'go live'), /passed its check/);
    l = await testVersion(admin.id, l.id, latest(l).id);
    assert.equal(latest(l).status, 'PASSED');
    assert.match(latest(l).evalReport?.liveNote ?? '', /rules only/);
    const v1 = latest(l).id;
    l = await activateVersion(admin.id, l.id, v1, 'first release');
    assert.ok((await listActiveLenses()).some((a) => a.slug === l.slug));
    l = await addVersion(admin.id, l.id, { body: `${BODY} Then read the auditor’s notes.` });
    const v2 = latest(l).id;
    await testVersion(admin.id, l.id, v2);
    await activateVersion(admin.id, l.id, v2, 'better');
    l = await activateVersion(admin.id, l.id, v1, 'worse answers');
    assert.equal(l.activeVersion, 1);
    assert.equal(l.versions.find((v) => v.id === v1)?.body, BODY);
    assert.deepEqual(l.history.map((h) => h.action), ['lens.rolled_back', 'lens.activated', 'lens.tested', 'lens.version_added', 'lens.activated', 'lens.tested', 'lens.created']);
  });
  it('fails a lens that names an investor or asks for a verdict', async () => {
    let l = await create('Think like Warren Buffett and finish with a buy or sell verdict on the company.');
    l = await testVersion(admin.id, l.id, latest(l).id);
    assert.equal(latest(l).status, 'FAILED');
    assert.ok(latest(l).evalReport!.findings.length >= 2);
  });
  it('asks test questions when a model is available', async () => {
    const good = await create();
    const reply = (prompt: string) => (/tool-result/.test(prompt) ? goodAnswer : /NSE:EXBANK/.test(prompt) ? { tools: [{ name: 'getFacts', input: { instrumentId: 'NSE:EXBANK', metricKeys: ['nim'], periods: 1 } }] } : getRoce);
    const passed = await testVersion(admin.id, good.id, latest(good).id, { configured: true, runtime: mockRuntime((_c, p) => reply(p)).runtime });
    assert.equal(latest(passed).status, 'PASSED');
    assert.equal(latest(passed).evalReport?.live?.cases.length, 6);
    // The answers are kept, so that whoever wrote the guide can read what it does.
    for (const c of latest(passed).evalReport!.live!.cases) assert.ok(c.company && c.answer!.headline && Array.isArray(c.answer!.lines), c.question);
    assert.ok(latest(passed).evalReport!.live!.cases[0].answer!.lines.some((l) => l.includes('21.4%')));
    const bad = await create();
    const advice = { json: { ...goodAnswer.json, headline: 'This is a good buy.' } };
    const failed = await testVersion(admin.id, bad.id, latest(bad).id, { configured: true, runtime: mockRuntime((_c, p) => (/tool-result|REJECTED/.test(p) ? advice : getRoce)).runtime });
    assert.equal(latest(failed).status, 'FAILED');
  });
  it('is used by the copilot only while live', async () => {
    const p = await investor();
    let l = await create();
    await assert.rejects(ask(p.id, question({ lensSlug: l.slug })), /no longer available/);
    l = await testVersion(admin.id, l.id, latest(l).id);
    await activateVersion(admin.id, l.id, latest(l).id, 'go live');
    const r = await ask(p.id, question({ lensSlug: l.slug }), { deps: fakeDeps({ runtime: mockRuntime([getRoce, goodAnswer]).runtime }) });
    const run = await db.aiRun.findUniqueOrThrow({ where: { id: r.runId } });
    assert.ok(JSON.stringify(run.promptRefs).includes(`lens:${l.slug}`));
  });
  it('steers the board, the plan and the full report, and the question says which guide it was', async () => {
    const p = await investor();
    let l = await create();
    l = await testVersion(admin.id, l.id, latest(l).id);
    await activateVersion(admin.id, l.id, latest(l).id, 'go live');
    const board = mockRuntime([getRoce, goodAnswer]);
    const quick = await ask(p.id, question({ lensSlug: l.slug }), { deps: fakeDeps({ runtime: board.runtime }) });
    assert.ok(/research board beside the chat/.test(board.primary.seen[0]) && board.primary.seen[0].includes(BODY));
    const [asked] = (await getConversation(p.id, quick.conversationId)).messages;
    assert.ok(asked.content.type === 'question' && asked.content.guide === 'Cash first');

    const steps = ['Look up how ROCE moved', 'Read the latest report', 'Check the accounts'];
    const report = mockRuntime((_c, prompt) => (/Plan a research memo/.test(prompt) ? { json: { steps, sections: ['chart'] } } : /Write the memo from the findings/.test(prompt) ? goodAnswer : /tool-result|tool-call/.test(prompt) ? { json: { findings: [{ text: 'ROCE was 21.4%.', citationIds: ['f1'] }], gaps: [] } } : getRoce));
    const deps = fakeDeps({ runtime: report.runtime });
    const plan = await ask(p.id, question({ depth: 'deep', lensSlug: l.slug }), { deps });
    assert.ok(report.primary.seen[0].includes(BODY));
    // The approval does not name the guide again: the plan remembers it.
    const approve = (id: string, by = p) => ask(by.id, question({ question: 'start', depth: 'deep', instrumentIds: [], plan: { id, steps } }), { deps });
    const memo = await approve(plan.runId);
    assert.equal(memo.message?.type, 'answer');
    const writer = report.primary.seen.find((s) => /Write the memo from the findings/.test(s));
    assert.ok(writer?.includes(BODY));
    assert.ok(JSON.stringify((await db.aiRun.findUniqueOrThrow({ where: { id: memo.runId } })).promptRefs).includes(`lens:${l.slug}`));

    // Taken offline between the question and the answer.
    const other = await investor();
    const late = await ask(other.id, question({ depth: 'deep', lensSlug: l.slug }), { deps });
    await deactivateLens(admin.id, l.id, 'worse answers');
    const chats = await db.conversation.count({ where: { userId: p.id } });
    await assert.rejects(ask(p.id, question({ lensSlug: l.slug })), (e: { code?: string; message: string }) => e.code === 'CONFLICT' && /guide is no longer available/.test(e.message));
    assert.equal(await db.conversation.count({ where: { userId: p.id } }), chats);
    await assert.rejects(approve(late.runId, other), /guide this plan was made with is no longer available/);
  });
  it('can be deleted while it is not live, by business admins only, and leaves its test questions and a record', async () => {
    const l = await create(), path = `/api/lenses/${l.id}`;
    const { id: questionId } = await createTestQuestion(admin.id, { question: 'Why did ROCE fall?', mustCover: 'Both years.', instrumentId: 'NSE:EXAMPLE', lensId: l.id });
    for (const who of [await investor(), await signUpStaff('staff_engineer')]) assert.equal((await call(lensRoute.DELETE, who.browser.request(path, 'DELETE'), { id: l.id })).status, 403);
    const checked = await testVersion(admin.id, l.id, latest(l).id);
    await activateVersion(admin.id, l.id, latest(checked).id, 'go live');
    const refused = await call(lensRoute.DELETE, admin.browser.request(path, 'DELETE'), { id: l.id });
    assert.equal(refused.status, 409);
    assert.match(refused.body.error!.message, /Take it offline first/);
    assert.equal((await getLensForAdmin(l.id)).activeVersion, 1);
    await deactivateLens(admin.id, l.id, 'worse answers');
    assert.equal((await getLensForAdmin(l.id)).testQuestions, 1);
    assert.equal((await call(lensRoute.DELETE, admin.browser.request(path, 'DELETE'), { id: l.id })).status, 200);
    await assert.rejects(getLensForAdmin(l.id), /could not find/);
    assert.equal(await db.lensVersion.count({ where: { lensId: l.id } }), 0);
    assert.equal((await db.testQuestion.findUniqueOrThrow({ where: { id: questionId } })).lensId, null);
    const [record] = await db.auditLog.findMany({ where: { target: `lens:${l.id}`, action: 'lens.deleted' } });
    assert.deepEqual([record.actorId, (record.meta as { title: string }).title], [admin.id, 'Cash first']);
    assert.equal((await call(lensRoute.DELETE, admin.browser.request(path, 'DELETE'), { id: l.id })).status, 404);
  });
  it('is for business admins only', async () => {
    const p = await investor();
    const staff = await signUpStaff('staff_engineer');
    const l = await create();
    for (const who of [p, staff]) {
      assert.equal((await call(lensesRoute.POST, who.browser.request('/api/lenses', 'POST', { slug: 'x-y', title: 'Title', description: 'Description', body: BODY }))).status, 403);
      assert.equal((await call(lensesRoute.GET, who.browser.request('/api/lenses?scope=admin'))).status, 403);
      assert.equal((await call(lensRoute.GET, who.browser.request('/x'), { id: l.id })).status, 403);
      assert.equal((await call(activateRoute.POST, who.browser.request('/x', 'POST', { reason: 'because' }), { id: l.id, versionId: latest(l).id })).status, 403);
      assert.equal((await call(lensesRoute.GET, who.browser.request('/api/lenses'))).status, 200);
    }
    assert.equal((await call(lensRoute.GET, admin.browser.request('/x'), { id: l.id })).status, 200);
    assert.equal((await getLensForAdmin(l.id)).activeVersion, null);
  });
});
