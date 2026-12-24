import 'server-only';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { BlobNotFoundError, del, get, head, list, put } from '@vercel/blob';
import { env } from '@/server/env';
import { AppError } from '@/server/lib/errors';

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
}
export class FileTooLargeError extends Error { constructor() { super('File is larger than allowed'); this.name = 'FileTooLargeError'; } }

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
const assertFolder = (folder: string) => { if (!/^[a-z]+\/[^/]+\/$/.test(folder)) throw new Error('Not a personal storage folder'); };

const blobStorage = (token: string): DocumentStorage => ({
  put: async (key, bytes, contentType) => { await put(key, Buffer.from(bytes), { access: 'private', token, contentType, addRandomSuffix: false, allowOverwrite: true }); },
  get: async (key, maxBytes = Infinity) => { const found = await get(key, { access: 'private', token, useCache: false }); return found?.stream ? readStream(found.stream, maxBytes) : null; },
  size: async (key) => { try { return (await head(key, { token })).size; } catch (e) { if (e instanceof BlobNotFoundError) return null; throw e; } },
  delete: async (key) => { await del(key, { token }); },
  deleteFolder: async (folder) => {
    assertFolder(folder);
    for (;;) {
      const { blobs } = await list({ prefix: folder, limit: 500, token });
      if (blobs.length === 0) return;
      await del(blobs.map((b) => b.pathname), { token });
    }
  },
});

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
};

let testStorage: DocumentStorage | null = null;
/** Tests only. */
export function setDocumentStorageForTests(next: DocumentStorage | null) { testStorage = next; }

export function documentStorage(): DocumentStorage {
  if (testStorage) return testStorage;
  const token = env().BLOB_READ_WRITE_TOKEN;
  if (token) return blobStorage(token);
  // A serverless disk is wiped between requests, so production must not pretend to store files on it.
  if (env().NODE_ENV === 'production') throw new AppError('NOT_CONFIGURED', 'Document uploads are not available yet.');
  return localStorage;
}
