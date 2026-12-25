import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import { call, closeDb, ORIGIN, signUp, type Person } from './auth.support.ts';
import { clearMarket, makeFiling, makeInstrument, makePdf, vector } from '../fixtures/market/factories.ts';
import { FakeStorage } from '../fixtures/storage/server.ts';
import * as documentRoute from '@/app/api/documents/[id]/route';
import * as fileRoute from '@/app/api/documents/[id]/file/route';
import * as completeRoute from '@/app/api/documents/complete/route';
import * as documentsRoute from '@/app/api/documents/route';
import * as linkRoute from '@/app/api/documents/upload-token/route';
import { MAX_UPLOAD_BYTES } from '@/lib/upload-limit';
import { db } from '@/server/db';
import { env, resetEnvForTests } from '@/server/env';
import { deleteAllUploads, filingService, uploadRequestSchema } from '@/server/filings';
import { purgeExpiredRecords } from '@/server/privacy';
import { setQueryEmbedderForTests } from '@/server/filings/embeddings';
import { indexFiling } from '@/server/filings/process';
import { secFetch, SecRefusedError, setSecFetcher } from '@/server/market/providers/sec/client';
import { marketService } from '@/server/market';

let asha: Person, ravi: Person, company: string;
const filler = 'The company describes its business in plain words so that this page holds enough readable text. ';
const pdf = (word: string) => makePdf([[filler, filler, `Opening page about ${word}`], [filler, filler, `Second page: the ${word} margin was 21 percent`]]);
before(async () => { await clearMarket(); asha = await signUp('asha'); ravi = await signUp('ravi'); company = (await makeInstrument()).id; });
afterEach(() => { setQueryEmbedderForTests(null); setSecFetcher(null); });
after(async () => { for (const p of [asha, ravi]) { await deleteAllUploads(p.id); rmSync(path.join(process.cwd(), '.data/documents/uploads', p.id), { recursive: true, force: true }); } await closeDb(); });

function uploadRequest(person: Person, bytes: Uint8Array, name = 'report.pdf', fields: Record<string, string> = {}) {
  const form = new FormData();
  form.set('file', new File([Buffer.from(bytes)], name));
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  const base = person.browser.request('/api/documents', 'POST');
  const headers = new Headers(base.headers);
  return new Request(`${ORIGIN}/api/documents`, { method: 'POST', headers, body: form });
}

describe('uploads', () => {
  it('belong to one person: another cannot list, search, read, download or delete them', async () => {
    const up = await call(documentsRoute.POST, uploadRequest(asha, pdf('zephyrine'), 'Annual report.pdf', { instrumentId: company }));
    assert.equal(up.status, 201);
    const doc = up.body.document as { id: string; title: string; isUpload: boolean };
    assert.deepEqual([doc.title, doc.isUpload], ['Annual report', true]);

    const mine = await filingService.search({ query: 'zephyrine margin', viewerId: asha.id, allowEmbedding: true });
    assert.deepEqual(mine.map((p) => [p.filing.id, p.page, p.instrumentId]).slice(0, 1), [[doc.id, 2, company]]);
    assert.ok((await filingService.getChunks(doc.id, asha.id)).every((p) => p.instrumentId === company));
    for (const viewerId of [ravi.id, null]) {
      assert.deepEqual(await filingService.search({ query: 'zephyrine margin', viewerId, allowEmbedding: true }), []);
      assert.deepEqual(await filingService.search({ query: 'zephyrine', viewerId, filingIds: [doc.id], allowEmbedding: true }), []);
      assert.deepEqual(await filingService.getChunks(doc.id, viewerId), []);
      assert.ok(!(await filingService.listFilings(company, viewerId)).some((f) => f.id === doc.id));
    }
    assert.ok(!(await marketService.getCompany(company))!.filings.some((f) => f.id === doc.id));
    assert.deepEqual((await call(documentsRoute.GET, ravi.browser.request('/api/documents'))).body.documents, []);
    assert.equal((await call(fileRoute.GET, ravi.browser.request('/x'), { id: doc.id })).status, 404);
    assert.equal((await call(documentRoute.DELETE, ravi.browser.request('/x', 'DELETE'), { id: doc.id })).status, 404);

    const file = await call(fileRoute.GET, asha.browser.request('/x'), { id: doc.id });
    assert.deepEqual([file.status, file.headers.get('content-type'), String(file.body).slice(0, 5)], [200, 'application/pdf', '%PDF-']);
    const stored = path.join(process.cwd(), '.data/documents', (await db.filing.findUniqueOrThrow({ where: { id: doc.id } })).storageKey!);
    assert.ok(existsSync(stored));
    assert.equal((await call(documentRoute.DELETE, asha.browser.request('/x', 'DELETE'), { id: doc.id })).status, 200);
    assert.ok(!existsSync(stored));
    assert.equal(await db.documentChunk.count({ where: { filingId: doc.id } }), 0);
  });

  it('keeps separate copies when two people upload the same file, and one copy per person', async () => {
    const bytes = pdf('quixotic');
    const send = (userId: string) => filingService.ingestUpload({ userId, instrumentId: null, title: 'Same', bytes });
    const [a, again, b] = [await send(asha.id), await send(asha.id), await send(ravi.id)];
    assert.equal(a.id, again.id);
    assert.notEqual(a.id, b.id);
    await filingService.deleteUpload(asha.id, a.id);
    assert.equal((await filingService.search({ query: 'quixotic', viewerId: ravi.id, allowEmbedding: true })).length, 2);
  });

  it('accepts only readable PDFs, whatever the file is called', async () => {
    for (const [bytes, message] of [[new TextEncoder().encode('<html>not a pdf</html>'), /not a PDF/], [new TextEncoder().encode('%PDF-1.4 broken'), /could not open/], [makePdf([['tiny']]), /no readable text/]] as const) {
      const r = await call(documentsRoute.POST, uploadRequest(asha, bytes, 'x.pdf'));
      assert.equal(r.status, 400);
      assert.match(r.body.error!.message, message);
    }
    const tooBig = new Uint8Array(MAX_UPLOAD_BYTES + 1); tooBig.set(new TextEncoder().encode('%PDF-'));
    await assert.rejects(filingService.ingestUpload({ userId: asha.id, instrumentId: null, title: 'big', bytes: tooBig }), /50 MB/);
    assert.equal((await call(documentsRoute.POST, uploadRequest(asha, pdf('q'), 'x.pdf', { instrumentId: 'NSE:NOPE' }))).status, 400);
  });
  it('are refused in production without private storage', async () => {
    process.env = { ...process.env, NODE_ENV: 'production' }; resetEnvForTests();
    try { await assert.rejects(filingService.ingestUpload({ userId: asha.id, instrumentId: null, title: 't', bytes: pdf('prod') }), /not available yet/); } finally { process.env = { ...process.env, NODE_ENV: 'test' }; resetEnvForTests(); }
  });
});

describe('uploads straight to storage', () => {
  const store = new FakeStorage();
  const useStore = (on: boolean) => { for (const [name, value] of Object.entries(store.env())) { if (on) process.env[name] = value; else delete process.env[name]; } resetEnvForTests(); };
  before(() => store.start());
  after(() => store.stop());
  beforeEach(() => { store.reset(); useStore(true); });
  afterEach(() => useStore(false));
  const pathFor = (p: Person) => `incoming/${p.id}/${randomUUID()}.pdf`;
  const askLink = (p: Person, pathname: string, size = 1000) => call(linkRoute.POST, p.browser.request('/x', 'POST', { pathname, size }));
  /** What the browser does with the link. */
  const send = (url: string, bytes: Uint8Array, type = 'application/pdf') => fetch(url, { method: 'PUT', headers: { 'content-type': type }, body: Buffer.from(bytes) });
  const complete = (p: Person, pathname: string, extra = {}) => call(completeRoute.POST, p.browser.request('/x', 'POST', { pathname, title: 'Annual report', ...extra }));

  it('tells the screen which way to upload', async () => {
    const mode = async () => (await call(documentsRoute.GET, asha.browser.request('/x'))).body.upload;
    assert.deepEqual(await mode(), { mode: 'storage', maxBytes: MAX_UPLOAD_BYTES, available: true, pathPrefix: `incoming/${asha.id}/` });
    useStore(false);
    assert.deepEqual(await mode(), { mode: 'direct', maxBytes: MAX_UPLOAD_BYTES, available: true, pathPrefix: `incoming/${asha.id}/` });
    assert.equal((await askLink(asha, pathFor(asha))).status, 503);
  });

  it('gives a link for one PDF of one size at one address in the caller’s own folder', async () => {
    const pathname = pathFor(asha), bytes = pdf('first');
    const link = await askLink(asha, pathname, bytes.byteLength);
    assert.equal(link.status, 200);
    const url = link.body.url as string;
    assert.ok(url.startsWith(`${store.url}/reports/${pathname}?`));
    assert.ok(!JSON.stringify(link.body).includes(encodeURIComponent(FakeStorage.settings.STORAGE_SECRET_ACCESS_KEY)));
    assert.equal((await send(url.replace(pathname, pathFor(asha)), bytes)).status, 403, 'another address');
    assert.equal((await send(url, bytes, 'text/html')).status, 403, 'another type');
    assert.equal((await send(url, new Uint8Array(MAX_UPLOAD_BYTES + 1))).status, 403, 'another size');
    assert.deepEqual(store.keys(), []);
    store.linkAge = 31;
    assert.equal((await send(url, bytes)).status, 403, 'an old link');
    store.linkAge = 0;
    assert.equal((await send(url, bytes)).status, 200);
    assert.deepEqual([...store.files.values()].map((f) => f.bytes.equals(Buffer.from(bytes))), [true]);

    const id = randomUUID();
    store.requests.length = 0;
    for (const bad of [pathFor(ravi), `uploads/${asha.id}/${id}.pdf`, `incoming/${asha.id}/../${ravi.id}/${id}.pdf`, `incoming/${asha.id}/sub/${id}.pdf`, `incoming/${asha.id}/${id}.html`, `incoming/${asha.id}x/${id}.pdf`, `/incoming/${asha.id}/${id}.pdf`]) assert.equal((await askLink(asha, bad)).status, 403, bad);
    for (const size of [0, -1, 1.5, '9', undefined]) assert.equal(uploadRequestSchema.safeParse({ pathname, size }).success, false, String(size));
    assert.match((await askLink(asha, pathFor(asha), MAX_UPLOAD_BYTES + 1)).body.error!.message, /50 MB/);
    assert.deepEqual(store.requests, [], 'refused before anything is signed');
    assert.equal((await askLink(asha, pathFor(asha), MAX_UPLOAD_BYTES)).status, 200);
  });

  it('says so when storage is down, and keeps the file for another try', async () => {
    const pathname = pathFor(asha);
    store.add(pathname, pdf('patience'));
    store.down = true;
    for (const r of [await askLink(asha, pathFor(asha)), await complete(asha, pathname)]) {
      assert.equal(r.status, 503);
      assert.match(r.body.error!.message, /could not reach the file store/);
      assert.ok(!JSON.stringify(r.body).includes(store.url));
    }
    store.down = false;
    const r = await complete(asha, pathname);
    assert.equal(r.status, 201);
    await filingService.deleteUpload(asha.id, (r.body.document as { id: string }).id);
    assert.deepEqual(store.keys(), []);
  });

  it('never reports a file as saved when the bucket is missing or refuses it', async () => {
    const pathname = pathFor(asha);
    store.hasBucket = false;
    for (const r of [await askLink(ravi, pathFor(ravi)), await complete(asha, pathname)]) assert.equal(r.status, 503);
    await assert.rejects(filingService.ingestUpload({ userId: asha.id, instrumentId: null, title: 't', bytes: pdf('unsaved') }), { code: 'UNAVAILABLE' });
    assert.equal(await db.filing.count({ where: { ownerUserId: asha.id, title: 't' } }), 0);
  });

  it('turns a finished upload into one document, however often and however fast it is asked', async () => {
    const pathname = pathFor(asha);
    store.add(pathname, pdf('heliotrope'));
    const all = await Promise.all([1, 2, 3].map(() => complete(asha, pathname, { instrumentId: company })));
    assert.deepEqual(all.map((r) => r.status), [201, 201, 201]);
    const ids = [...all, await complete(asha, pathname)].map((r) => (r.body.document as { id: string }).id);
    assert.equal(new Set(ids).size, 1);
    assert.equal(await db.filing.count({ where: { ownerUserId: asha.id, id: ids[0] } }), 1);
    assert.deepEqual(store.keys().map((k) => k.split('/')[0]), ['uploads'], 'the waiting copy is removed');
    assert.equal((await filingService.search({ query: 'heliotrope', viewerId: asha.id, allowEmbedding: true })).length, 2);
    assert.deepEqual(await filingService.search({ query: 'heliotrope', viewerId: ravi.id, allowEmbedding: true }), []);

    // The same file again, sent to a new address.
    const second = pathFor(asha);
    store.add(second, pdf('heliotrope'));
    for (let i = 0; i < 2; i += 1) assert.equal(((await complete(asha, second)).body.document as { id: string }).id, ids[0]);
    await filingService.deleteUpload(asha.id, ids[0]);
    assert.equal((await complete(asha, pathname)).status, 404);
  });

  it('never touches another person’s upload', async () => {
    const pathname = pathFor(asha);
    store.add(pathname, pdf('secretive'));
    for (const path of [pathname, `incoming/${ravi.id}/../${asha.id}/${pathname.split('/')[2]}`]) assert.equal((await complete(ravi, path)).status, 404);
    assert.deepEqual(store.calls(), []);
    assert.ok(store.files.has(pathname));
    assert.equal(await db.filing.count({ where: { ownerUserId: ravi.id, title: 'Annual report' } }), 0);
    assert.equal((await complete(asha, pathFor(asha))).status, 404, 'nothing was sent');
  });

  it('checks size and content itself and throws away what it refuses', async () => {
    const huge = new Uint8Array(MAX_UPLOAD_BYTES + 1); huge.set(new TextEncoder().encode('%PDF-'));
    for (const [bytes, hideSize, message] of [[new TextEncoder().encode('<script>'), false, /not a PDF/], [huge, false, /50 MB/], [huge, true, /50 MB/]] as const) {
      const pathname = pathFor(asha);
      store.hideSize = hideSize;
      store.add(pathname, bytes);
      const r = await complete(asha, pathname);
      assert.equal(r.status, 400);
      assert.match(r.body.error!.message, message);
      assert.equal(store.files.size, 0);
    }
    store.hideSize = false;
    const pathname = pathFor(asha);
    store.add(pathname, pdf('keepme'));
    assert.equal((await complete(asha, pathname, { instrumentId: 'NSE:NOPE' })).status, 400);
    assert.ok(store.files.has(pathname), 'a wrong company is not the file’s fault');
  });

  it('account erasure also removes files that were never finished', async () => {
    const [mine, theirs] = [pathFor(ravi), pathFor(asha)];
    store.add(mine, pdf('a')); store.add(theirs, pdf('b'));
    await deleteAllUploads(ravi.id);
    assert.deepEqual(store.keys(), [theirs]);
  });
  it('are deleted by the nightly job when nobody finished them within a day', async () => {
    const [old, recent] = [pathFor(asha), pathFor(ravi)];
    const kept = `uploads/${asha.id}/kept.pdf`;
    store.add(old, pdf('a'), new Date(Date.now() - 25 * 3_600_000)); store.add(recent, pdf('b'), new Date(Date.now() - 23 * 3_600_000)); store.add(kept, pdf('c'), new Date(0));
    assert.equal((await purgeExpiredRecords()).uploads, 1);
    assert.deepEqual(store.keys().sort(), [recent, kept].sort());
    store.down = true;
    await assert.rejects(purgeExpiredRecords(), /file store/);
  });
});

describe('search', () => {
  const embed = async (chunkId: string, v: number[]) => { await db.$executeRaw`UPDATE document_chunks SET embedding = ${`[${v.join(',')}]`}::vector, embedding_model = ${env().AI_MODEL_EMBEDDING} WHERE id = ${chunkId}`; };

  it('ranks the passage with most of the question’s words first, and still answers when some are missing', async () => {
    const { id } = await makeInstrument();
    await makeFiling(id, [
      { text: 'Risk is part of every business. Risk, risk and more risk is described here.' },
      { text: 'Our supply chain depends on two factories. A supply chain interruption is a serious risk.', section: 'Item 1A. Risk Factors' },
      { text: 'Dividends were paid in March.' },
    ]);
    const found = await filingService.search({ query: 'What are the supply chain risks for the factories in Ruritania?', instrumentIds: [id], viewerId: null, allowEmbedding: true });
    assert.equal(found.length, 2);
    assert.equal(found[0].section, 'Item 1A. Risk Factors');
    assert.deepEqual(await filingService.search({ query: 'the and of', instrumentIds: [id], viewerId: null, allowEmbedding: true }), []);
    assert.deepEqual(await filingService.search({ query: 'risk', instrumentIds: [], viewerId: null, allowEmbedding: true }), []);
    assert.doesNotReject(filingService.search({ query: `risk" OR ' | & ! :* <-> (`, viewerId: null, allowEmbedding: true }));
  });

  it('finds the right company by meaning even when hundreds of other companies’ passages are closer', async () => {
    const wanted = await makeInstrument();
    const other = await makeInstrument();
    const crowd = await makeFiling(other.id, Array.from({ length: 600 }, (_, i) => ({ text: `crowd ${i}` })));
    for (let i = 0; i < crowd.chunks.length; i += 100) await Promise.all(crowd.chunks.slice(i, i + 100).map((c, j) => embed(c.id, vector(0, (i + j) / 100_000))));
    const target = await makeFiling(wanted.id, [{ text: 'alpha' }, { text: 'beta' }]);
    await embed(target.chunks[0].id, vector(0, 0.9));
    await embed(target.chunks[1].id, vector(0, 0.5));
    setQueryEmbedderForTests(() => vector(0));
    const byCompany = await filingService.search({ query: 'zzz', instrumentIds: [wanted.id], viewerId: null, allowEmbedding: true });
    assert.deepEqual(byCompany.map((p) => p.text), ['beta', 'alpha']);
    assert.deepEqual((await filingService.search({ query: 'zzz', filingIds: [target.id], viewerId: null, allowEmbedding: true })).map((p) => p.text), ['beta', 'alpha']);
    assert.equal((await filingService.search({ query: 'zzz', viewerId: null, limit: 5, allowEmbedding: true })).length, 5);
  });

  it('merges words and meaning, and never uses vectors from another model or person', async () => {
    const { id } = await makeInstrument();
    const f = await makeFiling(id, [{ text: 'walrus colony' }, { text: 'walrus ivory' }, { text: 'unrelated' }]);
    await embed(f.chunks[1].id, vector(5));
    await embed(f.chunks[2].id, vector(5, 0.1));
    setQueryEmbedderForTests(() => vector(5));
    const both = await filingService.search({ query: 'walrus', instrumentIds: [id], viewerId: null, allowEmbedding: true });
    assert.equal(both[0].text, 'walrus ivory');
    assert.equal(both.length, 3);
    await db.$executeRaw`UPDATE document_chunks SET embedding_model = 'older/model' WHERE id = ${f.chunks[2].id}`;
    assert.equal((await filingService.search({ query: 'walrus', instrumentIds: [id], viewerId: null, allowEmbedding: true })).length, 2);

    const secret = await makeFiling(id, [{ text: 'private' }], { ownerUserId: asha.id, licence: 'USER' });
    await embed(secret.chunks[0].id, vector(5));
    const texts = async (viewerId: string | null) => (await filingService.search({ query: 'nothing', viewerId, limit: 50, allowEmbedding: true })).map((p) => p.text);
    assert.ok((await texts(asha.id)).includes('private'));
    assert.ok(!(await texts(ravi.id)).includes('private'));
    assert.ok(!(await texts(null)).includes('private'));
  });
});

describe('fetching SEC documents', () => {
  const sec = async (sourceUrl: string) => db.filing.create({ data: { instrumentId: company, type: 'ANNUAL_REPORT', form: '10-K', title: 't', source: 'sec-edgar', externalId: crypto.randomUUID(), licence: 'PUBLIC', sourceUrl } });

  it('does not follow a redirect off the SEC site', async () => {
    const hosts: string[] = [];
    setSecFetcher(async (url) => { hosts.push(url.hostname); return new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/latest/meta-data' } }); });
    await assert.rejects(secFetch('https://www.sec.gov/a.htm', 1000), /only be fetched from the SEC/);
    assert.deepEqual(hosts, ['www.sec.gov']);
    const f = await sec('https://internal.test/a.htm');
    assert.equal(await indexFiling(f.id), 'FAILED');
    assert.deepEqual(hosts, ['www.sec.gov']);
  });
  it('stops at the size limit and does not retry a refusal', async () => {
    setSecFetcher(async () => new Response('x'.repeat(2000)));
    await assert.rejects(secFetch('https://www.sec.gov/a.htm', 1000), /larger than allowed/);
    let calls = 0;
    setSecFetcher(async () => { calls += 1; return new Response('no', { status: 403 }); });
    await assert.rejects(secFetch('https://www.sec.gov/a.htm', 1000), SecRefusedError);
    assert.equal(calls, 1);
  });
  it('stores passages once, however often it runs', async () => {
    setSecFetcher(async () => new Response('<html><body><p>PART I</p><p>Item 1. Business</p><p>We make kites.</p></body></html>'));
    const f = await sec('https://www.sec.gov/Archives/edgar/data/1/2/k.htm');
    await indexFiling(f.id);
    assert.equal(await indexFiling(f.id), 'INDEXED');
    const chunks = await filingService.getChunks(f.id, null);
    assert.deepEqual(chunks.map((c) => c.section), [null, 'Part I, Item 1. Business']);
  });
});
