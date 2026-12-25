import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import { call, closeDb, signUp, type Person } from './auth.support.ts';
import { makeInstrument, makePdf } from '../fixtures/market/factories.ts';
import { testReports } from '../fixtures/reports/layouts.ts';
import { FakeStorage } from '../fixtures/storage/server.ts';
import * as completeRoute from '@/app/api/documents/complete/route';
import * as figuresRoute from '@/app/api/documents/[id]/figures/route';
import * as fileRoute from '@/app/api/documents/[id]/file/route';
import * as linkRoute from '@/app/api/documents/upload-token/route';
import * as exportRoute from '@/app/api/privacy/export/route';
import { db } from '@/server/db';
import { resetEnvForTests } from '@/server/env';
import { MAX_UPLOAD_BYTES } from '@/lib/upload-limit';
import { rateLimit, spendTransfer, tooManyViews, TRANSFER_UNITS } from '@/server/lib/rate-limit';
import { exportBytes, USER_TABLES } from '@/server/privacy/inventory';

const MB = 1024 * 1024;
const store = new FakeStorage();
const useStore = (on: boolean) => { for (const [name, value] of Object.entries(store.env())) { if (on) process.env[name] = value; else delete process.env[name]; } resetEnvForTests(); };
let p: Person;
/** In megabytes. They are counted in quarters. Screens opened are counted one by one. */
const unit = (what: string) => (what === 'views' ? 1 : TRANSFER_UNITS);
const used = async (what = 'sent') => ((await db.rateLimit.findFirst({ where: { key: `app:${what}:${p.id}` } }))?.count ?? 0) / unit(what);
const setUsed = (amount: number, what = 'sent') => { const count = amount * unit(what), key = `app:${what}:${p.id}`, lastRequest = Date.now(); return db.rateLimit.upsert({ where: { key }, create: { key, count, lastRequest }, update: { count, lastRequest } }); };
const filler = 'The company describes its business in plain words so that this page holds enough readable text. ';
const pdf = (word: string) => makePdf([[filler, filler, `About ${word}`], [filler, filler, `More about ${word}`]]);
/** The same PDF with an unused object of that size in the middle, as large pictures are. */
async function withFiller(pdfBytes: Uint8Array, size: number): Promise<Buffer> {
  const text = Buffer.from(pdfBytes).toString('latin1'), at = text.indexOf('xref\n0 '), count = Number(/xref\n0 (\d+)/.exec(text)![1]);
  const head = text.slice(0, at), extra = `${count} 0 obj\n<< /Length ${size} >>\nstream\n${'0'.repeat(size)}\nendstream\nendobj\n`;
  const table = text.slice(at).replace(`xref\n0 ${count}`, `xref\n0 ${count + 1}`).replace('trailer', `${String(head.length).padStart(10, '0')} 00000 n \ntrailer`).replace(`/Size ${count}`, `/Size ${count + 1}`).replace(/startxref\n\d+/, `startxref\n${head.length + extra.length}`);
  return Buffer.from(head + extra + table, 'latin1');
}
before(async () => { await store.start(); });
beforeEach(async () => { p = await signUp('transfer'); store.reset(); useStore(true); });
afterEach(() => useStore(false));
after(async () => { await store.stop(); await closeDb(); });

describe('a limit that is spent in different amounts', () => {
  it('is not used up by what it refuses', async () => {
    await setUsed(190);
    await assert.rejects(spendTransfer(p.id, 20 * MB), { code: 'RATE_LIMITED' });
    assert.equal(await used(), 190);
    await spendTransfer(p.id, 10 * MB);
    assert.equal(await used(), 200);
    await assert.rejects(spendTransfer(p.id, 1), (e: Error) => /^Too many requests\. Please wait .*(minute|hour).* and try again\.$/.test(e.message));
  });
  it('lets through exactly what fits when many ask at once', async () => {
    const all = await Promise.allSettled(Array.from({ length: 12 }, () => spendTransfer(p.id, 50 * MB)));
    assert.equal(all.filter((r) => r.status === 'fulfilled').length, 4);
    assert.equal(await used(), 200);
  });
  it('starts again after its hour, also for something larger than all of it', async () => {
    await setUsed(200);
    await db.rateLimit.updateMany({ where: { key: `app:sent:${p.id}` }, data: { lastRequest: Date.now() - 3_700_000 } });
    await spendTransfer(p.id, 900 * MB);
    assert.equal(await used(), 200);
  });
  it('counts plain requests as before', async () => {
    const key = `plain:${randomUUID()}`, rule = { max: 2, windowSec: 60 };
    await rateLimit(key, rule); await rateLimit(key, rule);
    for (let i = 0; i < 2; i += 1) await assert.rejects(rateLimit(key, rule), { code: 'RATE_LIMITED' });
  });
});

describe('every read of a stored file is counted', () => {
  const pathFor = () => `incoming/${p.id}/${randomUUID()}.pdf`;
  const complete = (pathname: string) => call(completeRoute.POST, p.browser.request('/x', 'POST', { pathname, title: 'Report' }));
  it('when an upload is finished, each time it is read, and not when it was already finished', async () => {
    const first = pathFor(), again = pathFor();
    store.add(first, pdf('kestrel')); store.add(again, pdf('kestrel'));
    assert.equal((await complete(first)).status, 201);
    assert.equal(await used(), 1);
    assert.equal((await complete(first)).status, 201);
    assert.equal(await used(), 1, 'a repeat reads nothing');
    // The same file at another address has no document of its own, so each repeat reads it again.
    for (const n of [2, 3]) { assert.equal((await complete(again)).status, 201); assert.equal(await used(), n); }
  });
  it('and refused before it is read. The file waits for another try', async () => {
    const pathname = pathFor();
    store.add(pathname, pdf('plover'));
    await setUsed(200);
    const r = await complete(pathname);
    assert.deepEqual([r.status, r.body.error!.code], [429, 'RATE_LIMITED']);
    assert.ok(store.files.has(pathname));
    assert.equal(await db.filing.count({ where: { ownerUserId: p.id } }), 0);
    store.hideSize = true; // then the most it could be is what counts
    await setUsed(155);
    assert.equal((await complete(pathname)).status, 429);
    await setUsed(0);
    assert.equal((await complete(pathname)).status, 201);
    assert.equal(await used(), MAX_UPLOAD_BYTES / MB);
  });
  it('a link costs nothing, and is not given when the file could not be read back', async () => {
    const link = (size: number) => call(linkRoute.POST, p.browser.request('/x', 'POST', { pathname: pathFor(), size }));
    assert.equal((await link(20 * MB)).status, 200);
    assert.equal(await used(), 0);
    await setUsed(190);
    assert.deepEqual([(await link(20 * MB)).status, (await link(5 * MB)).status, await used()], [429, 200, 190]);
  });
  it('a download too', async () => {
    const pathname = pathFor();
    store.add(pathname, pdf('avocet'));
    const { id } = (await complete(pathname)).body.document as { id: string };
    assert.equal((await call(fileRoute.GET, p.browser.request('/x'), { id })).status, 200);
    assert.equal(await used(), 2);
  });
  it('a part of a file costs that part, is fetched alone, and only for its owner', async () => {
    const pathname = pathFor(), bytes = pdf('dunlin');
    store.add(pathname, bytes);
    const { id } = (await complete(pathname)).body.document as { id: string };
    const ask = (range: string, who = p) => { const r = who.browser.request('/x'); r.headers.set('range', range); return fileRoute.GET(r, { params: Promise.resolve({ id }) }); };
    store.sent = 0;
    const part = await ask('bytes=5-24');
    assert.deepEqual([part.status, part.headers.get('content-range'), Buffer.from(await part.arrayBuffer())], [206, `bytes 5-24/${bytes.byteLength}`, Buffer.from(bytes.slice(5, 25))]);
    assert.deepEqual([await used(), store.sent], [1.25, 20]);
    assert.equal((await ask(`bytes=0-${bytes.byteLength + 500}`)).headers.get('content-range'), `bytes 0-${bytes.byteLength - 1}/${bytes.byteLength}`);
    assert.equal((await ask(`bytes=${bytes.byteLength}-${bytes.byteLength + 5}`)).status, 416);
    assert.equal((await ask('bytes=0-10', await signUp('stranger'))).status, 404);
    await setUsed(200);
    assert.equal((await ask('bytes=0-10')).status, 429);
  });
  it('a report is read from a part of its file, and a store that fails in the middle is not taken for bad pages', async () => {
    const company = (await makeInstrument({ country: 'IN' })).id, pathname = pathFor(), report = testReports()[0].pdf;
    // A long file: the report, then two megabytes nobody needs to see.
    const large = new Uint8Array(await withFiller(report, 2 * MB));
    store.add(pathname, large);
    const { id } = (await complete(pathname)).body.document as { id: string };
    const read = () => call(figuresRoute.POST, p.browser.request('/x', 'POST', { instrumentId: company }), { id });
    store.failPartsAfter = 1;
    assert.match(String((await read()).body.error), /could not reach the file store/);
    store.failPartsAfter = Infinity; store.sent = 0;
    assert.equal((await read()).body.status, 'REVIEW');
    assert.ok(store.sent > 0 && store.sent < large.byteLength / 2, `${store.sent} of ${large.byteLength}`);
  });
  it('a store that knows no parts sends the whole file, and that is what counts', async () => {
    const pathname = pathFor(), bytes = new Uint8Array(await withFiller(testReports()[0].pdf, 3 * MB));
    store.add(pathname, bytes);
    const { id } = (await complete(pathname)).body.document as { id: string };
    await setUsed(0);
    store.wholeOnly = true;
    const ask = () => { const r = p.browser.request('/x'); r.headers.set('range', 'bytes=5-24'); return fileRoute.GET(r, { params: Promise.resolve({ id }) }); };
    assert.deepEqual(Buffer.from(await (await ask()).arrayBuffer()), Buffer.from(bytes.slice(5, 25)));
    assert.equal(await used(), 3.25);
    await setUsed(198);
    assert.equal((await ask()).status, 429);
  });
  it('a reading that fetches more than was paid for at the start pays for the rest as it comes', async () => {
    const company = (await makeInstrument({ country: 'IN' })).id, pathname = pathFor(), bytes = new Uint8Array(await withFiller(testReports()[0].pdf, 9 * MB));
    store.add(pathname, bytes);
    const { id } = (await complete(pathname)).body.document as { id: string };
    const read = () => call(figuresRoute.POST, p.browser.request('/x', 'POST', { instrumentId: company }), { id });
    store.wholeOnly = true; store.sent = 0;
    await setUsed(0);
    assert.equal((await read()).body.status, 'REVIEW');
    assert.ok(store.sent > 9 * MB);
    assert.ok(await used() >= store.sent / MB - 1 && await used() <= store.sent / MB + 3, `${await used()} counted, ${store.sent / MB} sent`);
  });
  it('a reading that runs out on the way says how long to wait, and can be tried again', async () => {
    const company = (await makeInstrument({ country: 'IN' })).id, pathname = pathFor(), bytes = new Uint8Array(await withFiller(testReports()[0].pdf, 9 * MB));
    store.add(pathname, bytes);
    const { id } = (await complete(pathname)).body.document as { id: string };
    const read = () => call(figuresRoute.POST, p.browser.request('/x', 'POST', { instrumentId: company }), { id });
    store.wholeOnly = true;
    await setUsed(190);
    const stopped = (await read()).body as unknown as { status: string; error: string };
    assert.deepEqual([stopped.status, /^Too many requests\. Please wait/.test(stopped.error)], ['FAILED', true]);
    await setUsed(0); store.wholeOnly = false;
    assert.equal((await read()).body.status, 'REVIEW');
  });
  it('a count from before, in whole megabytes, is not read as quarters', async () => {
    const pathname = pathFor(), bytes = testReports()[0].pdf;
    store.add(pathname, new Uint8Array(bytes));
    const { id } = (await complete(pathname)).body.document as { id: string };
    await setUsed(0); await setUsed(200, 'transfer');
    assert.equal((await fileRoute.GET(p.browser.request('/x'), { params: Promise.resolve({ id }) })).status, 200);
  });
  it('reading a report costs only the request that reads it, and a refusal leaves the report as it was', async () => {
    const company = (await makeInstrument({ country: 'IN' })).id;
    const document = async (bytes: Uint8Array = pdf(randomUUID())) => { const pathname = pathFor(); store.add(pathname, bytes); return ((await complete(pathname)).body.document as { id: string }).id; };
    const read = (id: string) => call(figuresRoute.POST, p.browser.request('/x', 'POST', { instrumentId: company }), { id });
    const state = (filingId: string) => db.reportRead.findUnique({ where: { filingId }, select: { status: true, attempts: true, error: true } });
    const [fresh, running, failed, done] = [await document(testReports()[0].pdf), await document(), await document(), await document()];
    await db.reportRead.create({ data: { filingId: running, status: 'READING', attempts: 1 } });
    await db.reportRead.create({ data: { filingId: failed, status: 'FAILED', attempts: 1, error: 'why' } });
    await db.reportRead.create({ data: { filingId: done, status: 'REVIEW', attempts: 1 } });
    await setUsed(100);
    for (const id of [running, done]) await read(id);
    assert.equal(await used(), 100);
    await setUsed(200);
    for (const id of [fresh, failed]) assert.equal((await read(id)).status, 429);
    assert.deepEqual([await state(fresh), await state(failed)], [null, { status: 'FAILED', attempts: 1, error: 'why' }]);
    await setUsed(0);
    await Promise.all([read(fresh), read(fresh), read(fresh)]);
    assert.deepEqual([await used(), (await state(fresh))!.status], [1, 'REVIEW']);
  });
});

describe('a person’s own data', () => {
  const download = () => call(exportRoute.GET, p.browser.request('/x'));
  it('can be had whatever was uploaded or downloaded, within a limit of its own', async () => {
    await setUsed(200);
    assert.equal((await download()).status, 200);
    assert.equal(await used(), 200);
    assert.equal(await used('export-sent'), 1);
  });
  it('counts by its real size, with chats, answers and boards and not only documents', async () => {
    const text = 'word '.repeat(200_000);
    const conversation = await db.conversation.create({ data: { userId: p.id, title: 't', messages: { create: { role: 'user', content: { type: 'question', text } } } } });
    await db.aiRun.create({ data: { userId: p.id, kind: 'QUICK_ANSWER', status: 'SUCCEEDED', conversationId: conversation.id, input: { question: text }, evidence: { text } } });
    const [estimate, real] = [await exportBytes(db, { id: p.id }), JSON.stringify(await Promise.all(Object.values(USER_TABLES).map((t) => t.load(db, { id: p.id })))).length];
    assert.ok(estimate > real * 0.8 && estimate < real * 1.5, `${estimate} for ${real}`);
    assert.equal((await download()).status, 200);
    assert.ok((await used('export-sent')) >= 3);
  });
});

it('a person who opens too many screens is told how long to wait', async () => {
  assert.equal(await tooManyViews(p.id), null);
  await setUsed(600, 'views');
  assert.match((await tooManyViews(p.id))!, /^Too many requests\. Please wait .* and try again\.$/);
});
