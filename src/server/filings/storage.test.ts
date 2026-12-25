import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { FakeStorage } from '../../../tests/fixtures/storage/server.ts';
import { resetEnvForTests } from '@/server/env';
import { documentStorage, FileTooLargeError } from './storage';

const store = new FakeStorage();
const KEY = 'uploads/person/file.pdf';
const pdf = new TextEncoder().encode('%PDF-1.7 a file');
/** Each test starts with a new address, so nothing is remembered from the one before. */
const files = () => documentStorage();
before(async () => { process.env.DATABASE_URL ??= 'postgresql://u:p@localhost/x'; process.env.BETTER_AUTH_SECRET ??= 'x'.repeat(32); });
beforeEach(async () => { if (store.url) await store.stop(); store.reset(); store.bucket = null; await store.start(); process.env.SUPABASE_URL = `${store.url}/`; process.env.SUPABASE_SECRET_KEY = FakeStorage.KEY; resetEnvForTests(); });
after(async () => { await store.stop(); delete process.env.SUPABASE_URL; delete process.env.SUPABASE_SECRET_KEY; resetEnvForTests(); });

describe('Supabase storage', () => {
  it('makes a private bucket for PDFs of up to 20 MB on first use, and only looks once', async () => {
    await Promise.all([files().put(KEY, pdf, 'application/pdf'), files().uploadUrl('incoming/person/a.pdf')]);
    assert.partialDeepStrictEqual(store.bucket, { public: false, file_size_limit: 20_971_520, allowed_mime_types: ['application/pdf'] });
    await files().put(KEY, pdf, 'application/pdf');
    assert.deepEqual(store.calls().filter((c) => c.includes('bucket')), ['PUT bucket/documents', 'POST bucket']);
  });
  it('closes a bucket that someone made public or opened to other files', async () => {
    store.bucket = { public: true, file_size_limit: 1e9, allowed_mime_types: ['text/html'] };
    await files().uploadUrl('incoming/person/a.pdf');
    assert.deepEqual(store.bucket, { public: false, file_size_limit: 20_971_520, allowed_mime_types: ['application/pdf'] });
  });
  it('stores, replaces, measures, reads with a cap and deletes', async () => {
    await files().put(KEY, new Uint8Array(3), 'application/pdf');
    await files().put(KEY, pdf, 'application/pdf');
    assert.equal(await files().size(KEY), pdf.byteLength);
    assert.deepEqual(await files().get(KEY), pdf);
    store.reportedSize = 1;
    await assert.rejects(files().get(KEY, 5), FileTooLargeError);
    await files().delete(KEY);
    await files().delete(KEY);
    assert.deepEqual([await files().size(KEY), await files().get(KEY)], [null, null]);
  });
  it('empties one person’s folder, however many files and pages, and no one else’s', async () => {
    await files().deleteFolder('incoming/person/'); // no bucket yet: nothing to delete
    await files().put(KEY, pdf, 'application/pdf');
    store.pageSize = 2;
    for (let i = 0; i < 5; i += 1) store.add(`incoming/person/${i}.pdf`, pdf);
    store.add('incoming/person2/x.pdf', pdf);
    await files().deleteFolder('incoming/person/');
    assert.deepEqual(store.keys().sort(), ['incoming/person2/x.pdf', KEY]);
    for (const bad of ['incoming/', 'incoming/person', '/', 'incoming/a/b/']) await assert.rejects(files().deleteFolder(bad), /personal storage folder/);
  });
  it('does not claim a folder is empty when files are left', async () => {
    await files().put('incoming/person/a.pdf', pdf, 'application/pdf');
    store.files.delete = () => false;
    try { await assert.rejects(files().deleteFolder('incoming/person/'), /Files are left/); } finally { delete (store.files as { delete?: unknown }).delete; }
  });
  it('reports a store that is down or refuses our key as unavailable, never as a missing file, and logs no address', async () => {
    await files().put(KEY, pdf, 'application/pdf');
    const lines: string[] = [];
    const write = console.error;
    console.error = (line: string) => { lines.push(line); };
    try {
      store.down = true;
      for (const work of [() => files().get(KEY), () => files().size(KEY), () => files().delete(KEY), () => files().deleteFolder('incoming/person/'), () => files().put(KEY, pdf, 'application/pdf')]) await assert.rejects(work(), { code: 'UNAVAILABLE' });
      store.down = false;
      process.env.SUPABASE_SECRET_KEY = 'sb_secret_another'; resetEnvForTests();
      await assert.rejects(files().size(KEY), { code: 'UNAVAILABLE' });
      process.env.SUPABASE_URL = 'http://127.0.0.1:1'; resetEnvForTests();
      await assert.rejects(files().uploadUrl('incoming/person/a.pdf'), { code: 'UNAVAILABLE' });
    } finally { console.error = write; }
    assert.equal(lines.length, 7);
    assert.ok(!/127\.0\.0\.1|sb_secret|person/.test(lines.join()), lines.join());
  });
});
