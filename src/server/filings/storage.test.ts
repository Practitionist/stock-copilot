import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { FakeStorage } from '../../../tests/fixtures/storage/server.ts';
import { env, resetEnvForTests } from '@/server/env';
import { documentStorage, FileTooLargeError } from './storage';

const store = new FakeStorage();
const KEY = 'uploads/person/file.pdf', WAITING = 'incoming/person/a.pdf';
const pdf = new TextEncoder().encode('%PDF-1.7 a file');
const files = () => documentStorage();
const set = (vars: Record<string, string | undefined>) => { for (const [name, value] of Object.entries(vars)) { if (value === undefined) delete process.env[name]; else process.env[name] = value; } resetEnvForTests(); };
/** What a browser does with a link. */
const put = async (url: string, body: Uint8Array, type = 'application/pdf') => { const res = await fetch(url, { method: 'PUT', headers: { 'content-type': type }, body: Buffer.from(body) }); return res.ok ? 'stored' : /<Code>(\w+)/.exec(await res.text())![1]; };
before(async () => { process.env.DATABASE_URL ??= 'postgresql://u:p@localhost/x'; process.env.BETTER_AUTH_SECRET ??= 'x'.repeat(32); await store.start(); });
beforeEach(() => { store.reset(); set({ ...store.env(), NEXT_PUBLIC_APP_URL: 'https://copilot.example.test', PREVIEW_URLS: undefined }); });
after(async () => { await store.stop(); set({ ...Object.fromEntries(Object.keys(store.env()).map((k) => [k, undefined])), NEXT_PUBLIC_APP_URL: undefined }); });

describe('storage settings', () => {
  it('are all or none, and say which are missing without showing the others', () => {
    set({ STORAGE_BUCKET: ' ', STORAGE_REGION: undefined });
    assert.throws(env, (e: Error) => /STORAGE_REGION \(missing/.test(e.message) && /STORAGE_BUCKET \(missing/.test(e.message) && !/STORAGE_ENDPOINT|test-key|secret/.test(e.message));
    set(Object.fromEntries(Object.keys(store.env()).map((k) => [k, undefined])));
    assert.equal(env().STORAGE_ENDPOINT, undefined);
  });
  it('take only an encrypted address, except on this machine', () => {
    set({ STORAGE_ENDPOINT: 'http://files.example.test' });
    assert.throws(env, /STORAGE_ENDPOINT \(must start with https/);
  });
  it('may hold a folder in the address, as Supabase’s does, and a slash at the end', async () => {
    set({ STORAGE_ENDPOINT: `${store.url}/storage/v1/s3/` });
    await assert.rejects(files().get(KEY), { code: 'UNAVAILABLE' }); // the stand-in has nothing there
    assert.deepEqual(store.calls(), [`GET storage/v1/s3/reports/${KEY}`]);
  });
});

describe('S3 storage', () => {
  it('stores, replaces, reads with a cap and deletes', async () => {
    await files().put(KEY, new Uint8Array(3), 'application/pdf');
    await files().put(KEY, pdf, 'application/pdf');
    assert.deepEqual(await files().get(KEY), pdf);
    for (const hideSize of [false, true]) { store.hideSize = hideSize; await assert.rejects(files().get(KEY, 5), FileTooLargeError); }
    await files().delete(KEY);
    await files().delete(KEY);
    assert.equal(await files().get(KEY), null);
  });
  it('gives a link for one file of one size and type at one address, for 30 minutes', async () => {
    const url = await files().uploadUrl(WAITING, pdf.byteLength) as string;
    assert.ok(!url.includes(FakeStorage.settings.STORAGE_SECRET_ACCESS_KEY));
    assert.deepEqual([new URL(url).searchParams.get('X-Amz-Expires'), new URL(url).searchParams.get('X-Amz-SignedHeaders')], ['1800', 'content-length;content-type;host']);
    for (const [link, body, type] of [[url, new Uint8Array(pdf.byteLength + 1)], [url, new Uint8Array(1)], [url, pdf, 'text/html'], [url.replace('/a.pdf', '/b.pdf'), pdf], [url.replace('Expires=1800', 'Expires=9999'), pdf]] as [string, Uint8Array, string?][]) assert.equal(await put(link, body, type), 'SignatureDoesNotMatch');
    assert.equal((await fetch(url)).status, 403, 'it cannot read');
    store.linkAge = 31;
    assert.equal(await put(url, pdf), 'AccessDenied');
    assert.deepEqual(store.keys(), []);
    store.linkAge = 29;
    assert.equal(await put(url, pdf), 'stored');
  });
  it('empties one person’s folder, however many files and pages, and no one else’s', async () => {
    await files().put(KEY, pdf, 'application/pdf');
    store.pageSize = 2;
    for (let i = 0; i < 25; i += 1) store.add(`incoming/person/${i} & <b>.pdf`, pdf);
    store.add('incoming/person2/x.pdf', pdf);
    await files().deleteFolder('incoming/person/');
    assert.deepEqual(store.keys().sort(), ['incoming/person2/x.pdf', KEY]);
    for (const bad of ['incoming/', 'incoming/person', '/', 'incoming/a/b/']) await assert.rejects(files().deleteFolder(bad), /personal storage folder/);
  });
  it('does not claim a folder is empty when files are left', async () => {
    await files().put(WAITING, pdf, 'application/pdf');
    store.files.delete = () => false;
    try { await assert.rejects(files().deleteFolder('incoming/person/'), /Files are left/); } finally { delete (store.files as { delete?: unknown }).delete; }
  });
  it('reports a store that is down, refuses our key or lacks the bucket as unavailable, never as a missing file, and logs no address', async () => {
    await files().put(KEY, pdf, 'application/pdf');
    const work = [() => files().get(KEY), () => files().delete(KEY), () => files().deleteFolder('incoming/person/'), () => files().purgeIncoming(new Date()), () => files().put(KEY, pdf, 'application/pdf'), () => files().uploadUrl(WAITING, 9)];
    const lines: string[] = [];
    const write = console.error;
    console.error = (line: string) => { lines.push(line); };
    try {
      const wrongs = [() => { store.down = true; }, () => { store.down = false; store.hasBucket = false; }, () => { store.hasBucket = true; set({ STORAGE_SECRET_ACCESS_KEY: 'another' }); }, () => { set({ STORAGE_ACCESS_KEY_ID: 'another' }); }, () => { set({ STORAGE_ENDPOINT: 'http://127.0.0.1:1' }); }];
      for (const wrong of wrongs) { wrong(); for (const job of work) await assert.rejects(job(), { code: 'UNAVAILABLE' }); }
      assert.deepEqual(wrongs.map((_, i) => /"reason":"(\w+)"/.exec(lines[i * work.length])![1]), ['InternalError', 'NoSuchBucket', 'SignatureDoesNotMatch', 'InvalidAccessKeyId', 'NO_ANSWER']);
    } finally { console.error = write; }
    assert.ok(!/127\.0\.0\.1|another|secret|person|reports/.test(lines.join()), lines.join());
  });
});

describe('which sites may send files from a browser', () => {
  const SITE = 'https://copilot.example.test';
  const ours = (...origins: string[]) => [{ origins, methods: ['PUT'], headers: ['content-type'] }];
  const ask = () => files().uploadUrl(WAITING, 9);
  const writes = () => store.requests.filter((r) => r.path.endsWith('?cors') && r.method === 'PUT').length;
  /** What a browser asks a store before it sends a file from another site. */
  const mayUpload = async (origin: string) => (await fetch(`${store.url}/reports/${WAITING}`, { method: 'OPTIONS', headers: { origin, 'access-control-request-method': 'PUT', 'access-control-request-headers': 'content-type' } })).ok;

  it('is only this one: a rule for everyone is replaced, a missing one is made, and the right one is left alone', async () => {
    for (const rules of [store.rules, null, ours(SITE, '*'), ours('https://old.example.test'), ours(SITE, 'https://old.example.test')]) {
      store.rules = rules;
      await ask();
      assert.deepEqual(store.rules, ours(SITE));
    }
    const before = writes();
    await ask();
    assert.equal(writes(), before);
  });
  it('repairs a rule that does not allow the site, PUT and the type together', async () => {
    for (const rules of [
      [{ origins: [SITE], methods: ['PUT'], headers: [] }],
      [{ origins: [SITE], methods: ['GET'], headers: ['content-type'] }, { origins: ['https://other.example.test'], methods: ['PUT'], headers: ['content-type'] }],
      [{ origins: [SITE], methods: ['PUT'], headers: ['x-other'] }, { origins: [SITE], methods: ['GET'], headers: ['content-type'] }],
    ]) {
      store.rules = rules;
      assert.equal(await mayUpload(SITE), false, 'the stand-in refuses it, as a real store does');
      await ask();
      assert.equal(await mayUpload(SITE), true);
      assert.deepEqual(store.rules, ours(SITE));
    }
  });
  it('is every recent preview, when they share a bucket, and never more than ten addresses', async () => {
    const preview = (n: number) => [`https://branch-${n}.example.test`, `https://build-${n}.example.test`];
    for (let n = 1; n <= 7; n += 1) { set({ PREVIEW_URLS: preview(n).join(' ') }); await ask(); }
    assert.deepEqual(store.rules, ours(...[7, 6, 5, 4, 3].flatMap(preview)));
    // An older one that is still allowed changes nothing. One that fell off comes back in front.
    const before = writes();
    set({ PREVIEW_URLS: preview(4).join(' ') }); await ask();
    assert.equal(writes(), before);
    set({ PREVIEW_URLS: preview(1).join(' ') }); await ask();
    assert.deepEqual(store.rules, ours(...[1, 7, 6, 5, 4].flatMap(preview)));
  });
  it('drops what we did not write ourselves, also for previews', async () => {
    set({ PREVIEW_URLS: 'https://branch.example.test' });
    for (const rules of [store.rules, ours('*', 'https://a.example.test'), [{ origins: ['https://a.example.test'], methods: ['PUT', 'GET'], headers: ['content-type'] }], [...ours('https://a.example.test'), ...ours('https://b.example.test')], ours('http://a.example.test', 'https://*.example.test')]) {
      store.rules = rules;
      await ask();
      assert.deepEqual(store.rules, ours('https://branch.example.test'));
    }
  });
  it('keeps only encrypted addresses of other previews', async () => {
    store.rules = ours('http://localhost:3000', 'https://a.example.test');
    set({ PREVIEW_URLS: 'https://branch.example.test' });
    await ask();
    assert.deepEqual(store.rules, ours('https://branch.example.test', 'https://a.example.test'));
  });
  it('does not stop uploads where a store has no such rule', async () => {
    store.corsRules = false;
    const warn = console.warn; console.warn = () => undefined;
    try { assert.equal(await put(await files().uploadUrl(WAITING, pdf.byteLength) as string, pdf), 'stored'); } finally { console.warn = warn; }
  });
});
