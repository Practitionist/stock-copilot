import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import http, { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import { call, closeDb, signUp, type Person } from './auth.support.ts';
import { clearMarket, makeInstrument } from '../fixtures/market/factories.ts';
import { linesPdf } from '../fixtures/documents/pdf.ts';
import { CALL, EARLIER_CALL, RESULTS, TRAPPED, YEAR_CALL } from '../fixtures/documents/made-up.ts';
import { testReports } from '../fixtures/reports/layouts.ts';
import * as documentRoute from '@/app/api/documents/[id]/route';
import * as fileRoute from '@/app/api/documents/[id]/file/route';
import * as figuresRoute from '@/app/api/documents/[id]/figures/route';
import * as linkRoute from '@/app/api/documents/link/route';
import type { DocumentView, MessageContent } from '@/contracts';
import { db } from '@/server/db';
import { deleteAllUploads, filingService, saidAndReported } from '@/server/filings';
import { setLinkNetworkForTests } from '@/server/filings/link/open';
import { createAiService } from '@/server/ai/service';
import { defaultDeps } from '@/server/ai/deps';
import { mockRuntime, type Reply } from '@/server/ai/testing/mock-model';

/* A made-up investor site. The product's own fetcher asks it, only the wire is ours. */
let asha: Person, ravi: Person, server: Server, files: Record<string, Uint8Array | number>, asked: string[];
const SITE = 'https://ir.example.com';
before(async () => {
  await clearMarket();
  [asha, ravi] = [await signUp('asha'), await signUp('ravi')];
  server = createServer((req, res) => { asked.push(req.url!); const f = files[req.url!] ?? 404; if (typeof f === 'number') { res.writeHead(f).end(); return; } res.writeHead(200, { 'content-length': String(f.length) }).end(Buffer.from(f)); });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
});
beforeEach(async () => {
  asked = [];
  // One made-up site and few people for many tests: the hourly limits of links are not what they are about.
  await db.rateLimit.deleteMany({ where: { key: { contains: 'link' } } });
  files = { '/q2.pdf': linesPdf(CALL), '/q1.pdf': linesPdf(EARLIER_CALL), '/q4.pdf': linesPdf(YEAR_CALL), '/results.pdf': linesPdf(RESULTS), '/trapped.pdf': linesPdf(TRAPPED), '/page.pdf': new TextEncoder().encode('<html>Sign in</html>'), '/annual.pdf': testReports()[0].pdf };
  setLinkNetworkForTests({ resolve: async () => [{ address: '23.45.67.89', family: 4 }], request: (url, { headers, signal }) => http.request({ host: '127.0.0.1', port: (server.address() as AddressInfo).port, path: url.pathname, headers, signal, agent: false }) });
});
afterEach(async () => { setLinkNetworkForTests(null); for (const p of [asha, ravi]) await deleteAllUploads(p.id); });
after(async () => { server.closeAllConnections(); server.close(); await closeDb(); });

const link = (p: Person, url: string) => call(linkRoute.POST, p.browser.request('/api/documents/link', 'POST', { url }));
const read = async (p: Person, file: string): Promise<DocumentView> => { const r = await link(p, `${SITE}/${file}`); assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body.document as DocumentView; };
const change = (p: Person, id: string, body: unknown) => call(documentRoute.PATCH, p.browser.request(`/x/${id}`, 'PATCH', body), { id });

describe('a document from a link', () => {
  it('is fetched once, known for what it is, and kept without its file', async () => {
    const d = await read(asha, 'q2.pdf');
    assert.deepEqual([d.type, d.company, d.periodEnd, d.date, d.sourceUrl, d.hasFile], ['TRANSCRIPT', { id: null, name: 'Example Pumps Limited' }, '2026-09-30', '2026-10-21', `${SITE}/q2.pdf`, false]);
    assert.equal(d.title, 'Example Pumps call transcript, period to 30 September 2026');
    assert.ok(d.opening.points.some((p) => p.about === 'Margins' && p.page === 2 && p.who === 'Ravi Menon'));
    assert.deepEqual(asked, ['/robots.txt', '/q2.pdf']);
    const again = await read(asha, 'q2.pdf#page=3');
    assert.equal(again.id, d.id);
    assert.equal(asked.length, 2);
    const row = await db.filing.findUniqueOrThrow({ where: { id: d.id } });
    assert.deepEqual([row.storageKey, row.ownerUserId, row.licence], [null, asha.id, 'USER']);
    assert.ok(!existsSync(path.join(process.cwd(), '.data/documents/uploads', asha.id)));
    assert.equal((await call(fileRoute.GET, asha.browser.request('/x'), { id: d.id })).status, 404);
  });
  it('belongs to one person', async () => {
    const d = await read(asha, 'q2.pdf');
    assert.equal((await call(documentRoute.GET, ravi.browser.request('/x'), { id: d.id })).status, 404);
    assert.equal((await change(ravi, d.id, { title: 'Mine now' })).status, 404);
    assert.deepEqual(await filingService.search({ query: 'operating margin', viewerId: ravi.id, filingIds: [d.id], allowEmbedding: false }), []);
    assert.equal((await call(linkRoute.POST, new Request('http://localhost:3000/api/documents/link', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url: `${SITE}/q2.pdf` }) }))).status, 401);
    // The same link read by someone else is a document of their own.
    assert.notEqual((await read(ravi, 'q2.pdf')).id, d.id);
  });
  it('is refused in plain words, and then nothing is left behind', async () => {
    files['/closed.pdf'] = 403;
    for (const [url, status, why] of [[`${SITE}/page.pdf`, 400, /web page, not a PDF/], [`${SITE}/closed.pdf`, 400, /did not let us open/], ['https://nsearchives.nseindia.com/a.pdf', 400, /NSE does not allow/], ['http://ir.example.com/q2.pdf', 400, /https/], ['https://169.254.169.254/x', 400, /cannot be opened/], ['hello', 400, /not a web address/]] as const) {
      const r = await link(asha, url);
      assert.equal(r.status, status);
      assert.match(r.body.error!.message, why);
    }
    assert.equal(await db.filing.count({ where: { ownerUserId: asha.id } }), 0);
  });
  it('counts towards what a person may transfer, and stops there before reading', async () => {
    const p = await signUp('limit');
    await read(p, 'q2.pdf');
    const row = () => db.rateLimit.findUniqueOrThrow({ where: { key: `app:sent:${p.id}` } });
    assert.equal((await row()).count, 4); // one megabyte, counted in quarters
    await db.rateLimit.update({ where: { key: `app:sent:${p.id}` }, data: { count: 800 } });
    asked = [];
    assert.equal((await link(p, `${SITE}/q1.pdf`)).status, 429);
    assert.deepEqual(asked, []);
    await deleteAllUploads(p.id);
  });
  it('keeps the file only when its figures are to be checked against the page', async () => {
    const company = await makeInstrument({ coverage: false });
    const d = await read(asha, 'annual.pdf');
    await change(asha, d.id, { instrumentId: company.id });
    const r = await call(figuresRoute.POST, asha.browser.request('/x', 'POST', {}), { id: d.id });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const { storageKey } = await db.filing.findUniqueOrThrow({ where: { id: d.id } });
    const file = path.join(process.cwd(), '.data/documents', storageKey!);
    assert.ok(existsSync(file));
    await filingService.deleteUpload(asha.id, d.id);
    assert.ok(!existsSync(file));
  });
  it('is not checked against a page that has changed since', async () => {
    const company = await makeInstrument({ coverage: false });
    const d = await read(asha, 'annual.pdf');
    await change(asha, d.id, { instrumentId: company.id });
    files['/annual.pdf'] = linesPdf(RESULTS);
    await call(figuresRoute.POST, asha.browser.request('/x', 'POST', {}), { id: d.id });
    assert.match((await db.reportRead.findUniqueOrThrow({ where: { filingId: d.id } })).error!, /has changed since we read it/);
    assert.equal((await db.filing.findUniqueOrThrow({ where: { id: d.id } })).storageKey, null);
  });
});

describe('what it is', () => {
  it('finds the company in our list by its name, and the person can put it right', async () => {
    const pumps = await makeInstrument({ name: 'Example Pumps Ltd', country: 'IN' }), other = await makeInstrument({ name: 'Other Works Ltd' });
    const d = await read(asha, 'q2.pdf');
    assert.equal(d.company!.id, pumps.id);
    const fixed = (await change(asha, d.id, { title: 'My notes on the call', type: 'OTHER', instrumentId: other.id, periodEnd: '2026-06-30', date: null })).body.document as DocumentView;
    assert.deepEqual([fixed.title, fixed.type, fixed.company!.id, fixed.periodEnd, fixed.date], ['My notes on the call', 'OTHER', other.id, '2026-06-30', null]);
    const unlisted = (await change(asha, d.id, { instrumentId: null, companyName: 'A Private Firm' })).body.document as DocumentView;
    assert.deepEqual(unlisted.company, { id: null, name: 'A Private Firm' });
    assert.equal((await change(asha, d.id, { instrumentId: 'NSE:NOPE' })).status, 400);
    assert.equal((await change(asha, d.id, { type: 'NOVEL' })).status, 400);
    assert.equal((await change(asha, d.id, { periodEnd: '31/03/2026' })).status, 400);
    await clearMarket();
  });
  it('keeps its company while charts use its figures', async () => {
    const d = await read(asha, 'q2.pdf'), other = await makeInstrument({ country: 'IN' });
    await db.reportStatement.create({ data: { filingId: d.id, basis: 'CONSOLIDATED', periodEnd: new Date('2026-03-31'), reportEnd: new Date('2026-03-31'), entityType: 'GENERAL', currency: 'INR', items: {}, places: {} } });
    const r = await change(asha, d.id, { instrumentId: other.id });
    assert.equal(r.status, 409);
    assert.match(r.body.error!.message, /Take them out of use first/);
  });
  it('knows the others of the same kind and company', async () => {
    const [older, newer] = [await read(asha, 'q1.pdf'), await read(asha, 'q2.pdf')];
    await read(asha, 'results.pdf');
    assert.deepEqual(newer.siblings.map((s) => s.id), [older.id]);
  });
});

describe('asking about it', () => {
  const ask = async (p: Person, question: string, documentIds: string[], replies: Reply[] | null) => {
    if (replies) await call((await import('@/app/api/privacy/consents/route')).POST, p.browser.request('/x', 'POST', { purpose: 'AI_PROCESSING', granted: true }));
    let message: MessageContent | null = null;
    const mock = mockRuntime(replies ?? [{ text: '' }]);
    const service = createAiService({ deps: () => ({ ...defaultDeps(), runtime: mock.runtime, adviceCheck: false }), configured: () => replies !== null });
    await service.ask({ userId: p.id, signal: new AbortController().signal, request: { question, depth: 'quick', instrumentIds: [], includePortfolio: false, documentIds, idempotencyKey: crypto.randomUUID() }, emit: (e) => { if (e.type === 'done') message = e.message; } });
    const m = message as MessageContent | null;
    assert.equal(m?.type, 'answer', JSON.stringify(m));
    return { answer: m as Extract<MessageContent, { type: 'answer' }>, seen: mock.primary.seen };
  };
  it('answers without AI from this document alone, for a company nobody has heard of', async () => {
    const d = await read(asha, 'q2.pdf');
    const { answer } = await ask(asha, 'What did they say about margins?', [d.id], null);
    assert.equal(answer.outcome, 'FACTS_ONLY');
    assert.equal(answer.charged, false);
    assert.ok(answer.citations.length > 0 && answer.citations.every((c) => c.type === 'passage' && c.filingId === d.id && c.page !== null));
    assert.match(JSON.stringify(answer.answer), /Ravi Menon, management/);
    const none = await ask(asha, 'What did they say about lithium?', [d.id], null);
    assert.equal(none.answer.answer.headline, 'We found nothing about this in the document.');
  });
  it('gives the model the whole of a short document, without the orders hidden in it, and draws no board', async () => {
    const d = await read(asha, 'trapped.pdf');
    const { answer, seen } = await ask(asha, 'What was revenue?', [d.id], [{ json: { headline: 'Asha Rao said revenue for the quarter was ₹412 crore.', headlineCitationIds: ['p2'], sections: [{ title: 'What the filings say', blocks: [{ text: 'Revenue for the quarter was ₹412 crore, an increase of 9% over the same quarter last year.', citationIds: ['p2'] }] }], gaps: [], followUps: [] } }]);
    assert.equal(answer.outcome, 'VERIFIED');
    assert.equal(answer.board, undefined);
    assert.ok(!seen[0].includes('9,999') && seen[0].includes('sentence removed'));
    assert.ok(seen[0].includes('Karan Vora (analyst)'));
    const quote = answer.citations[0];
    assert.ok(quote.type === 'passage' && quote.provenance.sourceUrl === `${SITE}/trapped.pdf` && quote.page === 2);
  });
  it('answers from the document also when the question speaks of a group of banks, and compares the banks when no document is chosen', async () => {
    for (const [id, name] of [['NSE:HDFCBANK', 'HDFC Bank Limited'], ['NSE:ICICIBANK', 'ICICI Bank Limited'], ['NSE:AXISBANK', 'Axis Bank Limited'], ['NSE:KOTAKBANK', 'Kotak Mahindra Bank Limited']]) await makeInstrument({ id, name, country: 'IN', coverage: true });
    const d = await read(asha, 'q2.pdf'), question = 'How do margins compare with all private sector banks?';
    const about = (await ask(asha, question, [d.id], null)).answer;
    assert.ok(about.citations.length > 0 && about.citations.every((c) => c.type === 'passage' && c.filingId === d.id));
    assert.equal(about.board, undefined);
    assert.doesNotMatch(JSON.stringify(about.answer), /Compared here/);
    assert.match(JSON.stringify((await ask(asha, question, [], null)).answer.answer), /Compared here: .*HDFC Bank/);
    await clearMarket();
  });
  it('says what the document lacks as a matter of the document, also when we hold that figure', async () => {
    const d = await read(asha, 'q2.pdf');
    const { answer } = await ask(asha, 'What was the debt to equity?', [d.id], [{ json: { headline: '', headlineCitationIds: [], sections: [], gaps: ['Debt to equity for FY2026 is not in the document.'], followUps: [] } }]);
    assert.equal(answer.outcome, 'FACTS_ONLY');
    assert.ok(answer.answer.gaps.some((g) => /^We did not find this in the document: debt to equity for FY2026\.$/i.test(g)), JSON.stringify(answer.answer.gaps));
    assert.equal(answer.board, undefined);
    assert.ok(answer.citations.every((c) => c.type === 'passage'));
  });
  it('sets what was said against what followed, without a model, and forgets a document that is deleted', async () => {
    const q1 = await read(asha, 'q1.pdf');
    assert.equal(q1.compare, null);
    const q2 = await read(asha, 'q2.pdf'), q4 = await read(asha, 'q4.pdf');
    assert.deepEqual([q2.compare, q4.compare], ['You have two calls of Example Pumps', 'You have three calls of Example Pumps']);
    const margin = async (person = asha) => (await saidAndReported(person.id, q4.id))?.rows.find((r) => r.measure === 'operating_margin');
    const row = (await margin())!;
    assert.deepEqual([row.due, row.targets.map((t) => [t.range, t.result, t.page]), row.reported!.figure, row.reported!.page, row.reason], ['2027-03-31', [['above 15%', 'BELOW', 2], ['14% to 15%', 'WITHIN', 2]], '14.4%', 2, null]);
    assert.equal(await margin(ravi), undefined);

    // One chosen document is enough: the others of the company are the other side. A model is never asked.
    const { answer, seen } = await ask(asha, 'Did they meet their margin guidance?', [q4.id], [{ text: 'must not be called' }]);
    assert.deepEqual([answer.charged, answer.modelLabel, seen.length], [false, null, 0]);
    assert.match(answer.answer.sections[0].title, /^Operating margin, period to 31 March 2027: within the range$/);
    assert.match(JSON.stringify(answer.answer), /Said: above 15%, then 14% to 15%\. Reported: 14\.4%\./);
    assert.ok(answer.citations.every((c) => c.type === 'passage' && c.page === 2));

    await filingService.deleteUpload(asha.id, q4.id);
    const saved = JSON.stringify([await db.message.findMany({ where: { conversation: { userId: asha.id }, role: 'assistant' } }), await db.aiRun.findMany({ where: { userId: asha.id }, select: { output: true, evidence: true } })]);
    assert.doesNotMatch(saved, /14\.4%/);
    const left = (await saidAndReported(asha.id, q2.id))!.rows.find((r) => r.measure === 'operating_margin')!;
    assert.deepEqual([left.reported, left.targets.map((t) => t.result), left.reason], [null, [null, null], new Date().toISOString() < '2027-04' ? 'NOT_OVER' : 'NO_DOCUMENT']);
    await filingService.deleteUpload(asha.id, q1.id);
    assert.equal(await saidAndReported(asha.id, q2.id), null);
  });
  it('refuses a document of someone else, and one that is gone', async () => {
    const d = await read(asha, 'q2.pdf');
    await assert.rejects(ask(ravi, 'What did they say about margins?', [d.id], null), { code: 'NOT_FOUND' });
    assert.equal(await db.conversation.count({ where: { userId: ravi.id } }), 0);
  });
  it('leaves nothing of the document in saved answers once it is deleted', async () => {
    const d = await read(asha, 'q2.pdf');
    await ask(asha, 'What did they say about margins?', [d.id], [{ json: { headline: 'Ravi Menon said "The fall came from higher copper prices."', headlineCitationIds: ['p3'], sections: [{ title: 'What the filings say', blocks: [{ text: 'Ravi Menon said "We expect the operating margin to be in the range of 14% to 15% for the full year."', citationIds: ['p3'] }] }], gaps: [], followUps: [] } }]);
    const saved = async () => JSON.stringify([await db.message.findMany({ where: { conversation: { userId: asha.id }, role: 'assistant' } }), await db.aiRun.findMany({ where: { userId: asha.id }, select: { output: true, evidence: true, validation: true } })]);
    assert.match(await saved(), /higher copper prices/);
    await filingService.deleteUpload(asha.id, d.id);
    const after = await saved();
    for (const words of [/higher copper/, /range of 14%/, /operating margin was/, /ir\.example\.com/, /Example Pumps call transcript/]) assert.doesNotMatch(after, words);
    assert.equal(await db.documentChunk.count({ where: { filingId: d.id } }), 0);
  });
});
