import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import http, { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import { call, closeDb, signUp, type Person } from './auth.support.ts';
import { clearMarket, makeInstrument } from '../fixtures/market/factories.ts';
import { linesPdf } from '../fixtures/documents/pdf.ts';
import { CALL, EARLIER_CALL, RESULTS, TRAPPED, YEAR_CALL } from '../fixtures/documents/made-up.ts';
import { ANNUAL, ANNUAL_BEFORE } from '../fixtures/documents/annual.ts';
import { testReports } from '../fixtures/reports/layouts.ts';
import * as documentRoute from '@/app/api/documents/[id]/route';
import * as fileRoute from '@/app/api/documents/[id]/file/route';
import * as figuresRoute from '@/app/api/documents/[id]/figures/route';
import * as linkRoute from '@/app/api/documents/link/route';
import type { DocumentView, MessageContent } from '@/contracts';
import { db } from '@/server/db';
import { deleteAllUploads, filingService, getWarnings, saidAndReported } from '@/server/filings';
import { keepFile } from '@/server/filings/documents';
import { documentStorage } from '@/server/filings/storage';
import { setLinkNetworkForTests, type LinkNetwork } from '@/server/filings/link/open';
import { createAiService } from '@/server/ai/service';
import { defaultDeps } from '@/server/ai/deps';
import { removeLeftovers } from '@/server/privacy/deleted-source';
import { mockRuntime, type Reply } from '@/server/ai/testing/mock-model';

/* A made-up investor site. The product's own fetcher asks it, only the wire is ours. */
let asha: Person, ravi: Person, server: Server, files: Record<string, Uint8Array | number>, asked: string[];
const SITE = 'https://ir.example.com';
before(async () => {
  await clearMarket();
  [asha, ravi] = [await signUp('asha'), await signUp('ravi')];
  server = createServer((req, res) => { asked.push(req.url!); if (req.url === '/moved') { res.writeHead(302, { location: 'https://cdn.example.com/q2.pdf' }).end(); return; } const f = files[req.url!] ?? 404; if (typeof f === 'number') { res.writeHead(f).end(); return; } res.writeHead(200, { 'content-length': String(f.length) }).end(Buffer.from(f)); });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
});
beforeEach(async () => {
  asked = [];
  // One made-up site and few people for many tests: the hourly limits of links are not what they are about.
  await db.rateLimit.deleteMany({ where: { key: { contains: 'link' } } });
  files = { '/q2.pdf': linesPdf(CALL), '/q1.pdf': linesPdf(EARLIER_CALL), '/q4.pdf': linesPdf(YEAR_CALL), '/results.pdf': linesPdf(RESULTS), '/trapped.pdf': linesPdf(TRAPPED), '/page.pdf': new TextEncoder().encode('<html>Sign in</html>'), '/annual.pdf': testReports()[0].pdf, '/y26.pdf': linesPdf(ANNUAL), '/y25.pdf': linesPdf(ANNUAL_BEFORE) };
  setLinkNetworkForTests(network());
});
afterEach(async () => { setLinkNetworkForTests(null); for (const p of [asha, ravi]) await deleteAllUploads(p.id); });
after(async () => { server.closeAllConnections(); server.close(); await closeDb(); });

const network = (): LinkNetwork => ({ resolve: async () => [{ address: '23.45.67.89', family: 4 }], request: (url, { headers, signal }) => http.request({ host: '127.0.0.1', port: (server.address() as AddressInfo).port, path: url.pathname, headers, signal, agent: false }) });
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
  it('is read when its name has a stray %', async () => {
    files['/results%20100%.pdf'] = linesPdf(CALL);
    assert.equal((await link(asha, `${SITE}/results%20100%.pdf`)).status, 201);
  });
  it('counts for every site it leads to, and again when the file is fetched again', async () => {
    const base = network();
    setLinkNetworkForTests({ ...base, request: (url, o) => (url.hostname === 'ir.example.com' && url.pathname === '/go' ? http.request({ host: '127.0.0.1', port: (server.address() as AddressInfo).port, path: '/moved', headers: o.headers, signal: o.signal, agent: false }) : base.request!(url, o)) });
    const count = async (host: string) => (await db.rateLimit.findUnique({ where: { key: `app:link-site:${host}` } }))?.count ?? 0;
    const d = await link(asha, `${SITE}/go`);
    assert.equal(d.status, 201, JSON.stringify(d.body));
    assert.deepEqual([await count('ir.example.com'), await count('cdn.example.com')], [1, 1]);
    const row = await db.filing.findUniqueOrThrow({ where: { id: (d.body.document as DocumentView).id } });
    await keepFile(asha.id, row);
    assert.deepEqual([await count('ir.example.com'), await count('cdn.example.com')], [2, 2]);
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
  it('says what to look at twice in a report, sets it beside the year before, and forgets it with the report', async () => {
    const before = await read(asha, 'y25.pdf'), now = await read(asha, 'y26.pdf'), of = async (id: string, what: string, who = asha) => (await getWarnings(who.id, id)).items.find((i) => i.id === what)!;
    assert.deepEqual([(await db.filing.findUniqueOrThrow({ where: { id: now.id } })).warnings !== null, now.opening.questions[0]], [true, 'Any warnings in this report?']);
    const fraud = await of(now.id, 'fraud');
    assert.deepEqual([fraud.state, fraud.quotes[0].quote.includes('2 instances of fraud'), fraud.before?.state], ['FOUND', true, 'NONE']);
    assert.deepEqual([(await of(now.id, 'opinion')).also?.place, (await of(now.id, 'contingent')).before?.state, (await of(now.id, 'pledge')).state], ['COMPANY', 'FOUND', 'NOT_FOUND']);
    assert.deepEqual((await getWarnings(asha.id, now.id)).figures, { state: 'NOT_READ', basis: null, flags: [] });
    await assert.rejects(getWarnings(ravi.id, now.id), /could not find/);
    // One that was added before this existed gets it when it is asked for.
    await db.filing.update({ where: { id: before.id }, data: { warnings: { v: 0 } } });
    assert.equal((await of(before.id, 'resigned')).state, 'NONE');

    const { answer, seen } = await ask(asha, 'Any warnings in this report?', [now.id], [{ text: 'must not be called' }]);
    assert.deepEqual([answer.charged, seen.length, answer.outcome], [false, 0, 'FACTS_ONLY']);
    assert.ok(answer.citations.length > 5 && answer.citations.every((c) => c.type === 'passage' && c.page !== null));
    assert.ok(answer.citations.some((c) => c.type === 'passage' && c.section === 'The company (amounts in ₹ million, as the page says)' && c.quote.includes('₹ 4,200')));
    assert.match(answer.answer.gaps.join(' '), /We are not sure of anything about these: .*pledged.*They may still be in the report/);

    // Two reports: each is answered for, and what the check cannot read is named.
    const memo = await read(asha, 'q2.pdf'), both = (await ask(asha, 'Any warnings in both reports?', [before.id, now.id, memo.id], [{ text: 'must not be called' }])).answer;
    assert.deepEqual([...new Set(both.citations.map((c) => c.type === 'passage' && c.filingId))].sort(), [before.id, now.id].sort());
    assert.equal(new Set(both.answer.sections.map((s) => s.title)).size, both.answer.sections.length);
    assert.match(both.answer.gaps.at(-1)!, /annual reports only, so it left out/);
    await filingService.deleteUpload(asha.id, memo.id);
    // Every quote of a subject is there, because another subject may point to it.
    const { items } = await getWarnings(asha.id, now.id);
    for (const q of items.filter((i) => i.state === 'FOUND').flatMap((i) => i.quotes)) assert.ok(answer.citations.some((c) => c.type === 'passage' && c.quote === q.quote && c.page === q.page), q.quote);

    await filingService.deleteUpload(asha.id, before.id);
    assert.equal((await getWarnings(asha.id, now.id)).previous, null);
    await filingService.deleteUpload(asha.id, now.id);
    const left = JSON.stringify([await db.message.findMany({ where: { conversation: { userId: asha.id }, role: 'assistant' } }), await db.aiRun.findMany({ where: { userId: asha.id } })]);
    for (const w of [/instances of fraud/, /Fraud that was reported/, /resigned as Chief/, /things to look at twice/]) assert.doesNotMatch(left, w);
    await assert.rejects(getWarnings(asha.id, now.id), /could not find/);
  });
  it('does not write what it read in a deleted document into a new one with the same id', async () => {
    const { id } = await read(asha, 'y26.pdf'), old = await db.filing.update({ where: { id }, data: { warnings: { v: 0 } } });
    let asked: Promise<unknown> = Promise.resolve();
    // It has found the document and waits for its text. Meanwhile the document goes, and another takes its id.
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`LOCK TABLE document_chunks IN ACCESS EXCLUSIVE MODE`;
      asked = getWarnings(asha.id, id);
      await new Promise((done) => setTimeout(done, 400));
      await tx.filing.delete({ where: { id } });
      await tx.filing.create({ data: { ...old, said: undefined, opening: undefined, warnings: undefined, createdAt: new Date(old.createdAt.getTime() + 60_000) } });
    });
    await asked;
    assert.equal((await db.filing.findUniqueOrThrow({ where: { id } })).warnings, null);
    await filingService.deleteUpload(asha.id, id);
  });
  describe('deleting it', () => {
    const P = (id: string, text: string) => ({ text, citationIds: [id] });
    // In words that are nowhere in the document, with one sentence that also cites the other call.
    const own = (one: string, both: string[]): Reply => ({ json: { headline: 'Ravi Menon put the weaker quarter down to dearer copper.', headlineCitationIds: [one], sections: [{ title: 'What the filings say', blocks: [P(one, 'Ravi Menon named dearer copper as the reason.'), { text: 'Ravi Menon spoke about margins on both calls.', citationIds: both }] }], gaps: ['Dividend is not in the document.'], followUps: ['Why did copper get dearer for the pumps business?'] } });
    const everything = async (p: Person) => JSON.stringify([
      await db.message.findMany({ where: { conversation: { userId: p.id }, role: 'assistant' } }), await db.aiRun.findMany({ where: { userId: p.id } }), await db.boardVersion.findMany({ where: { board: { userId: p.id } } }),
      await db.boardShare.findMany({ where: { board: { userId: p.id } } }), await db.thesis.findMany({ where: { userId: p.id }, include: { claims: { include: { checks: true } } } }), await db.notification.findMany({ where: { userId: p.id } }),
    ]);
    const answers = async (p: Person) => (await db.message.findMany({ where: { conversation: { userId: p.id }, role: 'assistant' }, orderBy: { createdAt: 'asc' } })).map((m) => m.content as Extract<MessageContent, { type: 'answer' }>);
    let mira: Person;
    beforeEach(async () => { mira = await signUp('mira'); });
    afterEach(() => deleteAllUploads(mira.id));
    /** An answer about two calls as the product saves it, with what a person can make of it. */
    async function saved() {
      const [q1, q2] = [await read(mira, 'q1.pdf'), await read(mira, 'q2.pdf')];
      await ask(mira, 'What did they say about margins?', [q1.id, q2.id], [own('p6', ['p2', 'p6']), own('p6', ['p2', 'p6'])]);
      // All of it, also what our check of a made-up reply would have cut.
      const [m] = await db.message.findMany({ where: { conversation: { userId: mira.id }, role: 'assistant' } }), message = { ...(m.content as object), answer: (own('p6', ['p2', 'p6']) as { json: object }).json };
      await db.message.update({ where: { id: m.id }, data: { content: message } });
      const { id } = await db.aiRun.findFirstOrThrow({ where: { userId: mira.id } }), run = await db.aiRun.update({ where: { id }, data: { output: { message } } });
      return { q1, q2, run };
    }

    it('takes every sentence that rests on it, in any words and beside another source, and keeps what rests on the other', async () => {
      const { q1, q2 } = await saved();
      const before = await everything(mira);
      assert.match(before, /dearer copper[^]*both calls/);
      await filingService.deleteUpload(mira.id, q2.id);
      const after = await everything(mira);
      for (const w of [/dearer/i, /copper/i, /both calls/, /Dividend/i, new RegExp(q2.id)]) assert.doesNotMatch(after, w);
      const [a] = await answers(mira);
      assert.equal(a.answer.headline, 'Source deleted');
      assert.deepEqual([a.answer.followUps, a.answer.gaps.at(-1)], [[], 'A document used for this answer was deleted. Everything that rested on it has been removed.']);
      assert.equal(await db.filing.count({ where: { id: q1.id } }), 1);
    });
    it('takes the result of what was said against what followed', async () => {
      const [q1, q4] = [await read(mira, 'q1.pdf'), await read(mira, 'q4.pdf')];
      await ask(mira, 'Did they meet their margin guidance?', [q1.id, q4.id], null);
      assert.match(await everything(mira), /below the range/);
      await filingService.deleteUpload(mira.id, q4.id);
      const [a] = await answers(mira), text = JSON.stringify(a);
      for (const w of [/range/i, /14\.4/, /31 March 2027/, /of your documents/]) assert.doesNotMatch(text, w);
      // What the call that is left said is still there.
      assert.match(text, /above 15%/);
      assert.doesNotMatch(await everything(mira), /below the range/);
    });
    it('takes it out of a run that read it and cites nothing of it, of a thesis, a note and a shared board', async () => {
      const { q2, run } = await saved(), sentence = 'Ravi Menon named dearer copper as the reason.', cite = { ...(await answers(mira))[0].citations.find((c) => c.type === 'passage' && c.filingId === q2.id)!, id: 'p1' };
      await db.aiRun.update({ where: { id: run.id }, data: { validation: { outcome: 'VERIFIED', issues: [{ where: 'headline', kind: 'x', detail: 'copper got dearer' }] }, output: { ...(run.output as object), thesisDraft: { title: 'Dearer copper hurts', summary: 'Copper', claims: [] } } } });
      const quiet = await db.aiRun.create({ data: { userId: mira.id, kind: 'QUICK_ANSWER', status: 'SUCCEEDED', input: {}, evidence: { facts: [], passages: [{ id: 'p1', chunkId: 'c', filingId: q2.id, instrumentId: null }] }, output: {} } });
      const { id: conversationId } = await db.conversation.create({ data: { userId: mira.id, title: 'c', messages: { create: { role: 'assistant', runId: quiet.id, content: { type: 'answer', outcome: 'VERIFIED', charged: true, modelLabel: null, disclosure: '', citations: [], answer: { headline: 'Copper weighed on pumps.', headlineCitationIds: [], sections: [], gaps: [], followUps: [] } } } } } });
      const id = await makeInstrument({ id: `NSE:DEL${Date.now()}`, name: 'Delete Me' }).then((i) => (typeof i === 'string' ? i : i.id));
      const thesis = await db.thesis.create({ data: { userId: mira.id, instrumentId: id, title: 'Pumps', summary: `I think so. ${sentence}`, status: 'BROKEN', claims: { create: { ordinal: 1, kind: 'TEXT', text: sentence, status: 'BROKEN', checks: { create: { triggerKey: 't', result: 'BROKEN', observed: 3, explanation: 'Copper is dearer now.', evidence: [cite] } } } } } });
      const note = (n: number, text: string, by: string, citations: object[]) => ({ id: `b${n}`, type: 'note', title: 'Dearer copper', text, by, citations });
      const state = { blocks: [note(1, 'Pumps suffer from dearer copper.', 'COPILOT', [cite]), { ...note(2, `Remember: ${sentence}`, 'PERSON', []), title: 'Mine' }] };
      await db.board.create({ data: { userId: mira.id, conversationId, title: 'b', versions: { create: { version: 1, by: 'COPILOT', operations: [], state } }, share: { create: { tokenHash: `h${Date.now()}`, title: 'b', version: 1, state } } } });
      await filingService.deleteUpload(mira.id, q2.id);
      const after = await everything(mira);
      for (const w of [/dearer/i, /copper/i]) assert.doesNotMatch(after, w);
      const left = await db.thesis.findUniqueOrThrow({ where: { id: thesis.id }, include: { claims: { include: { checks: true } } } });
      assert.deepEqual([left.status, left.summary, left.claims[0].status, left.claims[0].checks[0].result, left.claims[0].checks[0].observed], ['DRAFT', 'I think so. Source deleted', 'UNCHECKED', 'NO_DATA', null]);
      assert.match(after, /Remember: Source deleted/);
    });
    it('cleans answers whose document went before this rule, once', async () => {
      const { q2 } = await saved();
      // As the product left them: citations emptied, sentences kept.
      const [m] = await db.message.findMany({ where: { conversation: { userId: mira.id }, role: 'assistant' } }), c = m.content as Extract<MessageContent, { type: 'answer' }>;
      const old = { ...c, citations: c.citations.map((x) => (x.type === 'passage' && x.filingId === q2.id ? { ...x, filingId: 'deleted', filingTitle: 'Deleted document', page: null, section: null, quote: 'Source deleted' } : x)) };
      await db.message.update({ where: { id: m.id }, data: { content: old } });
      await db.aiRun.updateMany({ where: { userId: mira.id }, data: { output: { message: old }, evidence: { facts: [], passages: [{ id: 'p6', deleted: true }] } } });
      await removeLeftovers();
      const after = JSON.stringify([await answers(mira), await db.aiRun.findMany({ where: { userId: mira.id } })]);
      for (const w of [/dearer/i, /copper/i, /both calls/]) assert.doesNotMatch(after, w);
      assert.equal(await removeLeftovers(), 0);
    });
    it('leaves an answer about another document whole', async () => {
      const [q1, q2] = [await read(mira, 'q1.pdf'), await read(mira, 'q2.pdf')];
      for (const d of [q1, q2]) await ask(mira, 'What did they say about helicopters?', [d.id], null);
      const other = (await answers(mira))[1];
      assert.match(other.answer.headline, /found nothing/);
      await filingService.deleteUpload(mira.id, q1.id);
      assert.deepEqual((await answers(mira))[1], other);
    });
    it('reaches the record of a later answer that repeated it, and of a thesis check that read it', async () => {
      const { q2 } = await saved(), repeated = 'Ravi Menon named dearer copper as the reason.';
      const later = await db.aiRun.create({ data: { userId: mira.id, kind: 'QUICK_ANSWER', status: 'SUCCEEDED', input: {}, evidence: {}, output: { message: { type: 'answer', answer: { headline: repeated } } } } });
      const { id: chunkId } = await db.documentChunk.findFirstOrThrow({ where: { filingId: q2.id } });
      const check = await db.aiRun.create({ data: { userId: mira.id, kind: 'THESIS_REVIEW', status: 'SUCCEEDED', input: { passages: [chunkId] }, evidence: {}, output: { verdict: 'WEAKENS', quotes: [], explanation: 'Copper got dearer.' } } });
      await filingService.deleteUpload(mira.id, q2.id);
      for (const id of [later.id, check.id]) assert.doesNotMatch(JSON.stringify((await db.aiRun.findUniqueOrThrow({ where: { id } })).output), /copper/i);
    });
    it('is quick for a long report and boards with a long history, and takes its quotes out of every version', async () => {
      const f = await db.filing.create({ data: { ownerUserId: mira.id, title: 'Long', type: 'ANNUAL_REPORT', source: 'upload', licence: 'USER', status: 'INDEXED', externalId: `${mira.id}:long` } });
      await db.documentChunk.createMany({ data: Array.from({ length: 2500 }, (_, i) => ({ filingId: f.id, ordinal: i, page: i, text: `Plain words of page ${i}.`, tokenCount: 6 })) });
      const { id: chunkId } = await db.documentChunk.findFirstOrThrow({ where: { filingId: f.id } });
      const blocks = [...Array.from({ length: 12 }, (_, i) => ({ id: `b${i}`, type: 'chart', kind: 'line', metricKeys: ['operating_margin', 'roce', 'revenue'], companyIds: Array.from({ length: 10 }, (_, k) => `NSE:COMPANY${k}`) })), ...[1, 2, 3, 4].map((n) => ({ id: `n${n}`, type: 'note', text: 'word '.repeat(240), by: 'PERSON', citations: [] }))];
      for (let b = 0; b < 6; b += 1) {
        const { id: conversationId } = await db.conversation.create({ data: { userId: mira.id, title: 'c' } }), { id: boardId } = await db.board.create({ data: { userId: mira.id, conversationId, title: 'b' } });
        const state = { blocks: b ? blocks : [...blocks, { id: 'q', type: 'quotes', title: 'Words about copper', passages: [{ chunkId, from: 0, to: 5, of: 20 }] }] };
        await db.boardVersion.createMany({ data: Array.from({ length: 200 }, (_, i) => ({ boardId, version: i + 1, by: 'PERSON', operations: [], state })) });
      }
      const t = Date.now();
      await filingService.deleteUpload(mira.id, f.id);
      assert.ok(Date.now() - t < 15_000, `${Date.now() - t} ms`);
      assert.doesNotMatch(await everything(mira), /Words about copper/);
      assert.equal(await db.boardVersion.count({ where: { board: { userId: mira.id } } }), 1200);
    });
    it('keeps file and document together when one half fails, and works the second time', async () => {
      const d = await filingService.ingestUpload({ userId: mira.id, instrumentId: null, title: 'Mine', bytes: linesPdf(CALL) }), { storageKey } = await db.filing.findUniqueOrThrow({ where: { id: d.id } });
      const store = documentStorage(), broken = mock.method(store, 'delete', async () => { throw new Error('file store is down'); });
      await assert.rejects(filingService.deleteUpload(mira.id, d.id), /down/);
      assert.equal(await db.filing.count({ where: { id: d.id } }), 1);
      broken.mock.restore();
      const lock = `lock_${Date.now()}`;
      await db.$executeRawUnsafe(`CREATE FUNCTION ${lock}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF OLD.id = '${d.id}' THEN RAISE EXCEPTION 'database is down'; END IF; RETURN OLD; END $$`);
      await db.$executeRawUnsafe(`CREATE TRIGGER ${lock} BEFORE DELETE ON filings FOR EACH ROW EXECUTE FUNCTION ${lock}()`);
      try { await assert.rejects(filingService.deleteUpload(mira.id, d.id)); } finally { await db.$executeRawUnsafe(`DROP FUNCTION ${lock}() CASCADE`); }
      assert.ok(await store.get(storageKey!), 'the file is still there with its document');
      await filingService.deleteUpload(mira.id, d.id);
      assert.deepEqual([await store.get(storageKey!), await db.filing.count({ where: { id: d.id } })], [null, 0]);
    });
    it('also reaches an answer that is still being written', async () => {
      const d = await read(mira, 'q2.pdf');
      await call((await import('@/app/api/privacy/consents/route')).POST, mira.browser.request('/x', 'POST', { purpose: 'AI_PROCESSING', granted: true }));
      const mock = mockRuntime([own('p3', ['p3'])]), run = mock.runtime.run.bind(mock.runtime);
      let shown: unknown = null;
      const runtime = { ...mock.runtime, run: async (...a: Parameters<typeof run>) => { const r = await run(...a); await filingService.deleteUpload(mira.id, d.id); return r; } } as typeof mock.runtime;
      await createAiService({ deps: () => ({ ...defaultDeps(), runtime, adviceCheck: false }), configured: () => true }).ask({ userId: mira.id, signal: new AbortController().signal, request: { question: 'What did they say about margins?', depth: 'quick', instrumentIds: [], includePortfolio: false, documentIds: [d.id], idempotencyKey: crypto.randomUUID() }, emit: (e) => { if (e.type === 'done') shown = e.message; } });
      const after = `${await everything(mira)}${JSON.stringify(shown)}`;
      for (const w of [/dearer/i, /copper/i]) assert.doesNotMatch(after, w);
      assert.match(JSON.stringify(shown), /Source deleted/);
    });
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
