import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

interface Bucket { public: boolean; file_size_limit: number; allowed_mime_types: string[] }
interface Stored { bytes: Buffer; createdAt: Date }

/**
 * Stands in for Supabase Storage over HTTP, with the paths, limits and error bodies of github.com/supabase/storage.
 * It answers most errors with status 400 and the real one in the body, as the real one does.
 */
export class FakeStorage {
  static readonly KEY = 'sb_secret_for_tests_only';
  readonly files = new Map<string, Stored>();
  readonly requests: { method: string; path: string; body: Buffer }[] = [];
  bucket: Bucket | null = null;
  url = '';
  /** What it says about a file's size, true or not. */
  reportedSize: number | null = null;
  /** Answers every request with status 500. */
  down = false;
  /** Upload links given out so far stop working. */
  expireLinks = () => { this.links.clear(); };
  /** The most files in one page of a list. */
  pageSize = 1000;
  private readonly links = new Map<string, string>();
  private readonly server = createServer((req, res) => { void this.answer(req, res).catch(() => res.destroy()); });

  async start(): Promise<this> {
    await new Promise<void>((done) => this.server.listen(0, '127.0.0.1', done));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    return this;
  }
  stop() { this.server.closeAllConnections(); return new Promise((done) => this.server.close(done)); }
  reset() { this.files.clear(); this.requests.length = 0; this.links.clear(); this.reportedSize = null; this.down = false; this.pageSize = 1000; }
  add(key: string, bytes: Uint8Array, createdAt = new Date()) { this.files.set(key, { bytes: Buffer.from(bytes), createdAt }); }
  keys() { return [...this.files.keys()]; }
  /** The requests made, without the project path: "GET object/info/documents/uploads/x.pdf". */
  calls() { return this.requests.map((r) => `${r.method} ${r.path}`); }

  private async answer(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url!, this.url);
    const path = decodeURIComponent(url.pathname).replace('/storage/v1/', '');
    const parts: Buffer[] = [];
    for await (const part of req) parts.push(part as Buffer);
    const body = Buffer.concat(parts);
    const send = (status: number, value: unknown) => { res.writeHead(status, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }); res.end(JSON.stringify(value)); };
    const refuse = (statusCode: number, code: string, error = code) => send(400, { statusCode: String(statusCode), code, error, message: code });
    if (req.method === 'OPTIONS') { res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'PUT', 'access-control-allow-headers': 'content-type' }); return res.end(); }
    this.requests.push({ method: req.method!, path, body });
    if (this.down) return send(500, { statusCode: '500', code: 'InternalError', error: 'Internal', message: 'Internal Server Error' });

    const json = <T>() => JSON.parse(body.toString() || '{}') as T;
    const store = (key: string, replace: boolean) => {
      if (!this.bucket) return refuse(404, 'NoSuchBucket', 'Bucket not found');
      if (!this.bucket.allowed_mime_types.includes(req.headers['content-type'] ?? '')) return refuse(415, 'InvalidMimeType', 'invalid_mime_type');
      if (body.byteLength > this.bucket.file_size_limit) return refuse(413, 'EntityTooLarge', 'Payload too large');
      if (this.files.has(key) && !replace) return refuse(409, 'KeyAlreadyExists', 'Duplicate');
      this.add(key, body);
      return send(200, { Key: `documents/${key}` });
    };
    const upload = /^object\/upload\/sign\/documents\/(.+)$/.exec(path)?.[1];
    if (upload && req.method === 'PUT') return this.links.get(url.searchParams.get('token') ?? '') === upload ? store(upload, false) : refuse(400, 'InvalidJWT');

    if (req.headers.apikey !== FakeStorage.KEY) return refuse(403, 'AccessDenied', 'Unauthorized');
    if (upload) {
      if (!this.bucket) return refuse(404, 'NoSuchBucket', 'Bucket not found');
      const token = `link.${this.links.size + 1}`;
      this.links.set(token, upload);
      return send(200, { url: `/object/upload/sign/documents/${upload}?token=${token}`, token });
    }
    if (path === 'bucket/documents' || path === 'bucket') {
      if (path.includes('/') && !this.bucket) return refuse(404, 'NoSuchBucket', 'Bucket not found');
      this.bucket = json<Bucket>();
      return send(200, { name: 'documents' });
    }
    if (!this.bucket) return refuse(404, 'NoSuchBucket', 'Bucket not found');
    if (path === 'object/list-v2/documents') {
      const { prefix, limit, cursor } = json<{ prefix: string; limit: number; cursor?: string }>();
      const all = this.keys().filter((k) => k.startsWith(prefix) && (!cursor || k > cursor)).sort();
      const page = all.slice(0, Math.min(limit, this.pageSize)), hasNext = all.length > page.length;
      return send(200, { folders: [], objects: page.map((name) => ({ id: name, name, created_at: this.files.get(name)!.createdAt.toISOString() })), hasNext, ...(hasNext ? { nextCursor: page.at(-1) } : {}) });
    }
    if (path === 'object/documents' && req.method === 'DELETE') {
      const gone = json<{ prefixes: string[] }>().prefixes.filter((k) => this.files.delete(k));
      return send(200, gone.map((name) => ({ name })));
    }
    const [, action, key] = /^object\/(?:(info|authenticated)\/)?documents\/(.+)$/.exec(path) ?? [];
    if (!key) return refuse(404, 'NoSuchRoute');
    if (req.method === 'POST') return store(key, req.headers['x-upsert'] === 'true');
    const file = this.files.get(key);
    if (!file) return refuse(404, 'NoSuchKey', 'not_found');
    if (action === 'info') return send(200, { name: key, size: this.reportedSize ?? file.bytes.byteLength });
    res.writeHead(200, { 'content-type': 'application/pdf' });
    return res.end(file.bytes);
  }
}
