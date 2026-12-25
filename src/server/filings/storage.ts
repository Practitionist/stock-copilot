import 'server-only';
import { createHash } from 'node:crypto';
import { mkdir, open, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { siteUrls } from '@/lib/site-url';
import { MAX_UPLOAD_BYTES } from '@/lib/upload-limit';
import { env } from '@/server/env';
import { AppError } from '@/server/lib/errors';
import { log } from '@/server/lib/log';
import { encodePart, signedHeaders, signedLink, type S3Keys } from './s3-sign';

/** Where uploaded originals live. Callers check ownership first; storage itself knows nothing about users. */
export interface DocumentStorage {
  put(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  /**
   * Null when there is no such file. Throws FileTooLargeError past `maxBytes`, whatever size the store reports. `before` is
   * told the size, or the most it can be, and stops the read by throwing. For a caller that does not know the size yet.
   */
  get(key: string, maxBytes?: number, before?: (bytes: number) => Promise<void>): Promise<Uint8Array | null>;
  /**
   * The bytes from `from` up to, not including, `to`. Null when there is no such file. `before` is told how much the store is
   * about to send, which is the whole file when it knows no parts, and stops it by throwing.
   */
  getPart(key: string, from: number, to: number, before?: (bytes: number) => Promise<void>): Promise<Uint8Array | null>;
  delete(key: string): Promise<void>;
  /** `folder` must end in a slash, so one person's folder can never match another's. */
  deleteFolder(folder: string): Promise<void>;
  /** An address where a browser can put one PDF of exactly `size` bytes at exactly this key, for 30 minutes. Null when files are kept on this machine. */
  uploadUrl(key: string, size: number): Promise<string | null>;
  /** Deletes files sent before `before` whose upload was never finished, and says how many. */
  purgeIncoming(before: Date): Promise<number>;
}
export class FileTooLargeError extends Error { constructor() { super('File is larger than allowed'); this.name = 'FileTooLargeError'; } }
const assertFolder = (folder: string) => { if (!/^[a-z]+\/[^/]+\/$/.test(folder)) throw new Error('Not a personal storage folder'); };

async function readStream(stream: ReadableStream<Uint8Array>, maxBytes: number): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  let size = 0;
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return new Uint8Array(Buffer.concat(parts));
    size += value.byteLength;
    if (size > maxBytes) { await reader.cancel(); throw new FileTooLargeError(); }
    parts.push(value);
  }
}

export interface S3Settings extends S3Keys { endpoint: string; bucket: string }
/** Long enough for 50 MB on a slow phone connection. */
const LINK_SECONDS = 30 * 60;
const unescape = (text: string) => text.replace(/&(amp|lt|gt|quot|apos|#(\d+));/g, (_, name: string, code?: string) => (code ? String.fromCodePoint(Number(code)) : { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[name]!));
const tag = (xml: string, name: string) => [...xml.matchAll(new RegExp(`<${name}>([^<]*)</${name}>`, 'g'))].map((m) => unescape(m[1]));

/** For a whole request, so also for the largest report on its way. */
const MOST_WAIT_MS = 60_000;
const MOST_SITES = 10;
/** The sites in a rule exactly as allowThisSite writes it: one rule, PUT with a content type, plain addresses. None for any other. */
function ourRule(xml: string): string[] {
  const [rule, ...more] = xml.split('<CORSRule>').slice(1);
  const origins = tag(rule ?? '', 'AllowedOrigin');
  const same = more.length === 0 && tag(rule ?? '', 'AllowedMethod').join() === 'PUT' && tag(rule ?? '', 'AllowedHeader').join().toLowerCase() === 'content-type';
  return same && origins.every((o) => /^https:\/\/[a-z\d.-]+(?::\d+)?$|^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(o)) ? origins : [];
}

/**
 * Any store that speaks S3: Neon, Supabase, Cloudflare R2, Amazon. Uses only what all of them document: put, get, delete
 * one file, list, and links signed in advance. The bucket is made by hand and is private.
 */
function s3Storage({ endpoint, bucket, ...keys }: S3Settings): DocumentStorage {
  const base = `${endpoint.replace(/\/+$/, '')}/${encodePart(bucket)}`;
  const file = (key: string) => new URL(`${base}/${key.split('/').map(encodePart).join('/')}`);
  const failed = (method: string, reason: string) => { log.error('storage.failed', { method, reason }); return new AppError('UNAVAILABLE', 'We could not reach the file store. Please try again in a moment.', { reason }); };

  /** The answer, and the store's own word for what went wrong. */
  async function send(method: string, url: URL, body?: Uint8Array, headers: Record<string, string> = {}): Promise<{ res: Response; problem: string | null }> {
    let res: Response;
    const signed = signedHeaders(keys, method, url, headers, body);
    try { res = await fetch(url, { method, headers: signed, cache: 'no-store', signal: AbortSignal.timeout(MOST_WAIT_MS), ...(body ? { body: Buffer.from(body) } : {}) }); } catch { throw failed(method, 'NO_ANSWER'); }
    return { res, problem: res.ok ? null : (tag(await res.text().catch(() => ''), 'Code')[0] ?? `HTTP_${res.status}`) };
  }
  /** Null when there is no such file. A missing bucket is an error: it means the settings are wrong. */
  async function call(method: string, url: URL, body?: Uint8Array, headers?: Record<string, string>): Promise<Response | null> {
    const { res, problem } = await send(method, url, body, headers);
    if (problem === 'NoSuchKey') return null;
    if (problem) throw failed(method, problem);
    return res;
  }
  async function list(prefix: string): Promise<{ key: string; changed: Date }[]> {
    const found: { key: string; changed: Date }[] = [];
    for (let token: string | undefined; ;) {
      const xml = await (await call('GET', new URL(`${base}?${new URLSearchParams({ 'list-type': '2', prefix, ...(token ? { 'continuation-token': token } : {}) })}`)))?.text();
      if (!xml?.includes('<ListBucketResult')) throw failed('GET', 'NOT_A_LIST');
      for (const entry of xml.split('<Contents>').slice(1)) found.push({ key: tag(entry, 'Key')[0], changed: new Date(tag(entry, 'LastModified')[0]) });
      if (tag(xml, 'IsTruncated')[0] !== 'true') return found;
      // Half a list would leave files behind and call it done.
      [token] = tag(xml, 'NextContinuationToken');
      if (!token) throw failed('GET', 'NOT_A_LIST');
    }
  }
  /** One request for each file: stores differ in what they want for deleting many at once. */
  async function remove(keys: string[]): Promise<void> {
    for (let i = 0; i < keys.length; i += 10) await Promise.all(keys.slice(i, i + 10).map((key) => call('DELETE', file(key))));
  }
  /**
   * Lets pages of this site send files from a browser. Asked before every link, because each preview has a new address.
   * Previews may share a bucket, so they keep each other's: the newest ten, read back from the rule this function writes. Any
   * other rule is replaced. Some stores have no such rule (Supabase) or keep it from our key, so not being able to set it
   * does not stop an upload. The signed link is what protects the bucket.
   */
  async function allowThisSite(): Promise<void> {
    const rule = new URL(`${base}?cors`);
    const own = siteUrls().map((url) => new URL(url).origin);
    const now = await send('GET', rule);
    let recent: string[] = [];
    if (now.problem) {
      const { status } = now.res;
      if (['NoSuchBucket', 'InvalidAccessKeyId', 'SignatureDoesNotMatch'].includes(now.problem) || status === 402 || (status >= 500 && status !== 501)) throw failed('GET', now.problem);
    } else {
      const allowed = ourRule(await now.res.text());
      if (process.env.PREVIEW_URLS) recent = allowed.filter((o) => o.startsWith('https:'));
      if (own.every((o) => allowed.includes(o)) && (recent.length > 0 || allowed.length === own.length)) return;
    }
    const origins = [...own, ...recent.filter((o) => !own.includes(o))].slice(0, MOST_SITES);
    const xml = `<CORSConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><CORSRule>${origins.map((o) => `<AllowedOrigin>${o}</AllowedOrigin>`).join('')}<AllowedMethod>PUT</AllowedMethod><AllowedHeader>content-type</AllowedHeader></CORSRule></CORSConfiguration>`;
    const set = await send('PUT', rule, Buffer.from(xml), { 'content-type': 'application/xml', 'content-md5': createHash('md5').update(xml).digest('base64') });
    if (set.problem) log.warn('storage.cors_not_set', { reason: set.problem });
  }
  return {
    put: async (key, bytes, contentType) => { if (!(await call('PUT', file(key), bytes, { 'content-type': contentType }))) throw failed('PUT', 'NoSuchKey'); },
    get: async (key, maxBytes = Infinity, before) => {
      const found = await call('GET', file(key));
      if (!found) return null;
      const size = found.headers.get('content-length');
      try {
        if (Number(size) > maxBytes) throw new FileTooLargeError();
        await before?.(size === null ? maxBytes : Number(size));
      } catch (e) { await found.body?.cancel(); throw e; }
      try { return found.body ? await readStream(found.body, maxBytes) : new Uint8Array(); } catch (e) { throw e instanceof FileTooLargeError ? e : failed('GET', 'CUT_OFF'); }
    },
    getPart: async (key, from, to, before) => {
      const found = await call('GET', file(key), undefined, { range: `bytes=${from}-${to - 1}` });
      if (!found) return null;
      // A store that knows no parts answers with the whole file and status 200.
      const size = found.headers.get('content-length');
      try { await before?.(found.status === 206 ? to - from : size === null ? MAX_UPLOAD_BYTES : Number(size)); } catch (e) { await found.body?.cancel(); throw e; }
      let bytes: Uint8Array;
      try { bytes = new Uint8Array(await found.arrayBuffer()); } catch { throw failed('GET', 'CUT_OFF'); }
      if (found.status !== 206) bytes = bytes.slice(from, to);
      if (bytes.byteLength !== to - from) throw failed('GET', 'CUT_OFF');
      return bytes;
    },
    delete: (key) => remove([key]),
    deleteFolder: async (folder) => {
      assertFolder(folder);
      await remove((await list(folder)).map((f) => f.key));
      if ((await list(folder)).length > 0) throw new Error('Files are left in a folder that was to be emptied');
    },
    uploadUrl: async (key, size) => {
      await allowThisSite();
      return signedLink(keys, 'PUT', file(key), { 'content-length': String(size), 'content-type': 'application/pdf' }, LINK_SECONDS);
    },
    purgeIncoming: async (before) => {
      const old = (await list('incoming/')).filter((f) => f.changed < before).map((f) => f.key);
      await remove(old);
      return old.length;
    },
  };
}

const root = () => path.join(process.cwd(), '.data', 'documents');
function localPath(key: string): string {
  const full = path.resolve(root(), key);
  if (!full.startsWith(root() + path.sep)) throw new Error('Storage key leaves the storage folder');
  return full;
}
const localStorage: DocumentStorage = {
  put: async (key, bytes) => { const file = localPath(key); await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, bytes); },
  get: async (key, maxBytes = Infinity, before) => {
    const bytes = await readFile(localPath(key)).catch((e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT') return null; throw e; });
    if (bytes && bytes.byteLength > maxBytes) throw new FileTooLargeError();
    if (bytes) await before?.(bytes.byteLength);
    return bytes;
  },
  getPart: async (key, from, to, before) => {
    await before?.(to - from);
    const handle = await open(localPath(key)).catch((e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT') return null; throw e; });
    if (!handle) return null;
    try { const bytes = Buffer.alloc(to - from), { bytesRead } = await handle.read(bytes, 0, bytes.length, from); return new Uint8Array(bytes.subarray(0, bytesRead)); } finally { await handle.close(); }
  },
  delete: async (key) => { await rm(localPath(key), { force: true }); },
  deleteFolder: async (folder) => { assertFolder(folder); await rm(localPath(folder), { recursive: true, force: true }); },
  uploadUrl: async () => null,
  purgeIncoming: async () => 0,
};

let testStorage: DocumentStorage | null = null;
/** Tests only. */
export function setDocumentStorageForTests(next: DocumentStorage | null) { testStorage = next; }

export function documentStorage(): DocumentStorage {
  if (testStorage) return testStorage;
  const { STORAGE_ENDPOINT: endpoint, STORAGE_REGION: region, STORAGE_BUCKET: bucket, STORAGE_ACCESS_KEY_ID: accessKeyId, STORAGE_SECRET_ACCESS_KEY: secretAccessKey, NODE_ENV } = env();
  if (endpoint && region && bucket && accessKeyId && secretAccessKey) return s3Storage({ endpoint, region, bucket, accessKeyId, secretAccessKey });
  // A serverless disk is wiped between requests, so production must not pretend to store files on it.
  if (NODE_ENV === 'production') throw new AppError('NOT_CONFIGURED', 'Document uploads are not available yet.');
  return localStorage;
}
