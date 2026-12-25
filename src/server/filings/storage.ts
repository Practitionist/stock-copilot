import 'server-only';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { env } from '@/server/env';
import { AppError } from '@/server/lib/errors';
import { log } from '@/server/lib/log';
import { MAX_UPLOAD_BYTES } from './upload-mode';

/** Where uploaded originals live. Callers check ownership first; storage itself knows nothing about users. */
export interface DocumentStorage {
  put(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  /** Null when there is no such file. Throws FileTooLargeError past `maxBytes`, whatever size the store reports. */
  get(key: string, maxBytes?: number): Promise<Uint8Array | null>;
  /** Size in bytes, or null when there is no such file. */
  size(key: string): Promise<number | null>;
  delete(key: string): Promise<void>;
  /** `folder` must end in a slash, so one person's folder can never match another's. */
  deleteFolder(folder: string): Promise<void>;
  /** An address where a browser can put one PDF at exactly this key while it is empty, without signing in. Null when files are kept on this machine. */
  uploadUrl(key: string): Promise<string | null>;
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

const BUCKET = 'documents';
const BUCKET_RULES = { public: false, file_size_limit: MAX_UPLOAD_BYTES, allowed_mime_types: ['application/pdf'] };
/** One check per address and running copy. */
const bucketReady = new Map<string, Promise<unknown>>();
interface Listed { name: string; created_at?: string | null }

/** Supabase Storage over its REST API: https://supabase.github.io/storage. The key opens every file, so it stays on the server. */
function supabaseStorage(projectUrl: string, secretKey: string): DocumentStorage {
  const base = `${new URL(projectUrl).origin}/storage/v1`;
  /** Null when there is no such file. Storage answers most errors with status 400 and the real one in the body. */
  async function call(method: string, at: string, body?: unknown, headers: Record<string, string> = { 'content-type': 'application/json' }): Promise<Response | null> {
    const failed = (reason: string) => { log.error('storage.failed', { method, action: at.split('/').slice(0, 2).join('/'), reason }); return new AppError('UNAVAILABLE', 'We could not reach the file store. Please try again in a moment.', { reason }); };
    let res: Response;
    try {
      res = await fetch(`${base}/${at}`, {
        method, cache: 'no-store', signal: AbortSignal.timeout(30_000), headers: { apikey: secretKey, authorization: `Bearer ${secretKey}`, ...(body === undefined ? {} : headers) },
        ...(body === undefined ? {} : { body: body instanceof Uint8Array ? Buffer.from(body) : JSON.stringify(body) }),
      });
    } catch { throw failed('NO_ANSWER'); }
    if (res.ok) return res;
    const { code, error } = (await res.json().catch(() => ({}))) as { code?: string; error?: string };
    if (code === 'NoSuchKey' || code === 'NoSuchBucket' || error === 'not_found') return null;
    throw failed(code ?? `HTTP_${res.status}`);
  }
  const file = (key: string) => `${BUCKET}/${key.split('/').map(encodeURIComponent).join('/')}`;
  /** Makes the private bucket the first time, and puts its rules back if someone changed them. */
  const ready = () => {
    const known = bucketReady.get(base);
    if (known) return known;
    const check = (async () => { if (!(await call('PUT', `bucket/${BUCKET}`, BUCKET_RULES))) await call('POST', 'bucket', { id: BUCKET, name: BUCKET, ...BUCKET_RULES }); })();
    bucketReady.set(base, check);
    check.catch(() => bucketReady.delete(base));
    return check;
  };
  /** For anything that needs the bucket. If it was deleted since we looked, it is made again. */
  async function inBucket(method: string, at: string, body: unknown, headers?: Record<string, string>): Promise<Response> {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      await ready();
      const res = await call(method, at, body, headers);
      if (res) return res;
      bucketReady.delete(base);
    }
    throw new AppError('UNAVAILABLE', 'We could not store the file. Please try again in a moment.');
  }
  async function list(prefix: string): Promise<Listed[]> {
    const found: Listed[] = [];
    for (let cursor: string | undefined; ;) {
      const page = (await (await call('POST', `object/list-v2/${BUCKET}`, { prefix, limit: 1000, cursor }))?.json()) as { objects: Listed[]; hasNext: boolean; nextCursor?: string } | undefined;
      found.push(...(page?.objects ?? []));
      cursor = page?.hasNext ? page.nextCursor : undefined;
      if (!cursor) return found;
    }
  }
  async function remove(keys: string[]): Promise<void> {
    for (let i = 0; i < keys.length; i += 500) await call('DELETE', `object/${BUCKET}`, { prefixes: keys.slice(i, i + 500) });
  }
  return {
    put: async (key, bytes, contentType) => { await inBucket('POST', `object/${file(key)}`, bytes, { 'content-type': contentType, 'x-upsert': 'true' }); },
    get: async (key, maxBytes = Infinity) => { const found = await call('GET', `object/authenticated/${file(key)}`); return found?.body ? readStream(found.body, maxBytes) : null; },
    size: async (key) => { const found = await call('GET', `object/info/${file(key)}`); return found ? ((await found.json()) as { size: number }).size : null; },
    delete: (key) => remove([key]),
    deleteFolder: async (folder) => {
      assertFolder(folder);
      await remove((await list(folder)).map((f) => f.name));
      if ((await list(folder)).length > 0) throw new Error('Files are left in a folder that was to be emptied');
    },
    uploadUrl: async (key) => {
      const signed = (await (await inBucket('POST', `object/upload/sign/${file(key)}`, {})).json()) as { token?: string };
      if (!signed.token) throw new Error('Storage gave no upload link');
      return `${base}/object/upload/sign/${file(key)}?token=${encodeURIComponent(signed.token)}`;
    },
    purgeIncoming: async (before) => {
      const old = (await list('incoming/')).filter((f) => f.created_at && new Date(f.created_at) < before).map((f) => f.name);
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
  get: async (key, maxBytes = Infinity) => {
    const bytes = await readFile(localPath(key)).catch((e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT') return null; throw e; });
    if (bytes && bytes.byteLength > maxBytes) throw new FileTooLargeError();
    return bytes;
  },
  size: async (key) => stat(localPath(key)).then((s) => s.size).catch((e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT') return null; throw e; }),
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
  const { SUPABASE_URL, SUPABASE_SECRET_KEY, NODE_ENV } = env();
  if (SUPABASE_URL && SUPABASE_SECRET_KEY) return supabaseStorage(SUPABASE_URL, SUPABASE_SECRET_KEY);
  // A serverless disk is wiped between requests, so production must not pretend to store files on it.
  if (NODE_ENV === 'production') throw new AppError('NOT_CONFIGURED', 'Document uploads are not available yet.');
  return localStorage;
}
