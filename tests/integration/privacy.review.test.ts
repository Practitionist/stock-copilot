import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { PASSWORD, call, closeDb, signUp, signUpStaff, type Person } from './auth.support.ts';
import { messageContentSchema } from '@/contracts';
import { db } from '@/server/db';
import { filingService } from '@/server/filings';
import { getPrivacyOverview } from '@/server/privacy';
import { USER_TABLES, countTables, type UserTable } from '@/server/privacy/inventory';
import * as customersRoute from '@/app/api/admin/customers/route';
import * as eraseRoute from '@/app/api/privacy/erase/route';

after(closeDb);
const erase = (p: Person) => call(eraseRoute.POST, p.browser.request('/x', 'POST', { confirm: 'DELETE MY ACCOUNT', password: PASSWORD }));

describe('one person’s data never stands in for another’s', () => {
  it('erasing one account leaves another person’s limits and pending codes alone', async () => {
    const domain = `z${randomUUID().slice(0, 8)}.test`;
    const p = await signUp('u', `_@${domain}`);
    const [other, key] = [`b@${domain}`, `app:x:zz${p.id}`];
    await db.verification.create({ data: { id: randomUUID(), identifier: `reset-${other}`, value: other, expiresAt: new Date() } });
    await db.rateLimit.create({ data: { key, count: 1, lastRequest: 1 } });
    await erase(p);
    assert.equal(await db.verification.count({ where: { value: other } }), 1);
    assert.equal(await db.rateLimit.count({ where: { key } }), 1);
  });

  it('staff search treats % and _ as ordinary characters', async () => {
    const staff = await signUpStaff('business_admin');
    const total = async (q: string) => (await call(customersRoute.GET, staff.browser.request(`/x?q=${encodeURIComponent(q)}`))).body.total;
    const odd = await signUp('u', `a_b${randomUUID()}@example.test`);
    assert.equal(await total('%%'), 0);
    assert.equal(await total(odd.email), 1);
    assert.equal(await total(odd.email.replace('a_b', 'a__')), 0);
  });
});

describe('counting', () => {
  it('matches the rows themselves for every table and never loads document text', async () => {
    const p = await signUp();
    await db.filing.create({ data: { ownerUserId: p.id, type: 'OTHER', title: 't', source: 'upload', licence: 'USER', chunks: { create: [{ ordinal: 0, text: 'x'.repeat(1000), tokenCount: 1 }, { ordinal: 1, text: 'y', tokenCount: 1 }] } } });
    const subject = { id: p.id };
    const counts = await countTables(db, subject);
    for (const [name, t] of Object.entries(USER_TABLES)) assert.equal(counts.get(name as UserTable), (await t.load(db, subject)).length, name);
    for (const t of Object.values(USER_TABLES)) t.load = () => { throw new Error('the overview must not load rows'); };
    assert.equal((await getPrivacyOverview(p.id)).categories.find((c) => c.id === 'documents')!.count, 3);
  });
});

describe('deleting an uploaded document', () => {
  let p: Person;
  before(async () => { p = await signUp(); await db.instrument.upsert({ where: { id: 'TEST:QUOTE' }, update: {}, create: { id: 'TEST:QUOTE', exchange: 'TEST', symbol: 'QUOTE', name: 'Quote Co', country: 'IN', currency: 'INR' } }); });
  it('removes its quotes from answers, run records and thesis checks, and leaves everything else', async () => {
    const quote = 'The Pune plant will close in March and staff will move';
    const other = 'Revenue rose steadily through the whole year';
    const make = (title: string, text: string) => db.filing.create({ data: { ownerUserId: p.id, type: 'OTHER', title, source: 'upload', licence: 'USER', status: 'INDEXED', chunks: { create: { ordinal: 0, text: `Opening words. ${text}. Closing words.`, tokenCount: 9 } } } });
    const [gone, kept] = [await make('Secret memo', quote), await make('Kept report', other)];
    const provenance = { source: 'upload', sourceUrl: null, asOf: '2026-01-01', licence: 'USER' as const };
    const cite = (id: string, f: { id: string; title: string }, q: string) => ({ type: 'passage' as const, id, filingId: f.id, filingTitle: f.title, page: 4, section: 'Plants', quote: q, provenance });
    const citations = [cite('p1', gone, quote), cite('p2', kept, other)];
    const message = {
      type: 'answer' as const, outcome: 'VERIFIED' as const, charged: true, modelLabel: null, disclosure: '', citations,
      answer: { headline: 'The plant is closing.', headlineCitationIds: ['p1'], followUps: [], gaps: [], sections: [{ title: 'Plants', blocks: [{ text: `Secret memo: “${quote}”`, citationIds: ['p1'] }, { text: 'It said "will close in March" plainly.', citationIds: ['p1'] }, { text: `Kept report: "${other}"`, citationIds: ['p2'] }] }] },
    };
    const conversation = await db.conversation.create({ data: { userId: p.id, title: 't', messages: { create: [{ role: 'assistant', content: message }, { role: 'user', content: { type: 'question', text: 'What about Pune?', depth: 'quick' } }] } } });
    const run = await db.aiRun.create({ data: { userId: p.id, kind: 'QUICK_ANSWER', status: 'SUCCEEDED', input: {}, output: { message }, evidence: { facts: [], passages: [{ id: 'p1', chunkId: 'chunk-of-the-erased-file', filingId: gone.id }, { id: 'p2', chunkId: 'c2', filingId: kept.id }] } } });
    const thesis = await db.thesis.create({ data: { userId: p.id, instrumentId: 'TEST:QUOTE', title: 't', summary: '', claims: { create: { ordinal: 0, text: 'c', kind: 'TEXT', checks: { create: [{ triggerKey: 'a', result: 'BROKEN', explanation: `The filing says "${quote}".`, evidence: [citations[0]] }, { triggerKey: 'b', result: 'HOLDS', explanation: `The filing says "${other}".`, evidence: [citations[1]] }] } } } } });

    await filingService.deleteUpload(p.id, gone.id);

    const saved = messageContentSchema.parse((await db.message.findFirstOrThrow({ where: { conversationId: conversation.id, role: 'assistant' } })).content);
    assert.ok(saved.type === 'answer');
    assert.deepEqual(saved.citations.map((c) => (c.type === 'passage' ? [c.filingTitle, c.quote, c.page] : [])), [['Deleted document', 'Source deleted', null], ['Kept report', other, 4]]);
    assert.deepEqual([saved.answer.headline, saved.answer.sections[0].blocks.map((b) => b.text)], ['Source deleted', ['Source deleted', `Kept report: "${other}"`]]);
    const checks = await db.thesisCheck.findMany({ where: { claim: { thesisId: thesis.id } }, orderBy: { triggerKey: 'asc' } });
    const after = await db.aiRun.findUniqueOrThrow({ where: { id: run.id } });
    const everything = JSON.stringify([saved, after, checks]);
    for (const trace of ['plant is closing', 'Pune', 'will close in March', 'Secret memo', gone.id, 'chunk-of-the-erased-file']) assert.ok(!everything.includes(trace), trace);
    assert.equal(everything.split(other).length - 1, 6, 'quotes from the other document are untouched');
    assert.deepEqual(checks.map((c) => [c.result, c.explanation === 'Source deleted']), [['NO_DATA', true], ['HOLDS', false]]);
    assert.equal((await db.thesisClaim.findFirstOrThrow({ where: { thesisId: thesis.id } })).status, 'HOLDS');
    assert.equal(await db.filing.count({ where: { id: gone.id } }), 0);
  });
});
