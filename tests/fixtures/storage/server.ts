import { createHash, createHmac } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

interface Stored { bytes: Buffer; type: string; changedAt: Date }
class Refusal extends Error { constructor(readonly status: number, readonly code: string) { super(code); } }

const LINK_MINUTE = 60_000;
const sha256 = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');
const hmac = (key: string | Buffer, text: string) => createHmac('sha256', key).update(text).digest();
/** Percent-encodes every byte except A-Z a-z 0-9 - . _ ~ as the signature rules ask. */
const strict = (text: string) => [...Buffer.from(text)].map((b) => (/[\w.~-]/.test(String.fromCharCode(b)) ? String.fromCharCode(b) : `%${b.toString(16).toUpperCase().padStart(2, '0')}`)).join('');
const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
const ageOf = (stamp: string) => Date.now() - Date.parse(stamp.replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/, '$1-$2-$3T$4:$5:$6Z'));

/**
 * Stands in for an S3 store over HTTP: one private bucket, addresses with the bucket in the path. It works out every
 * signature itself, from Amazon's description and not with our signer, over the request as it arrived. Errors are S3's XML.
 */
export class FakeStorage {
  /** Settings that make the app use this store. */
  static readonly settings = { STORAGE_REGION: 'ap-southeast-1', STORAGE_BUCKET: 'reports', STORAGE_ACCESS_KEY_ID: 'test-key-id', STORAGE_SECRET_ACCESS_KEY: 'test/secret+key' };
  readonly files = new Map<string, Stored>();
  readonly requests: { method: string; path: string; body: Buffer }[] = [];
  url = '';
  hasBucket = true;
  /** The rule for browsers. `*` is what a bucket made in Neon starts with. Null: none. */
  origins: string[] | null = ['*'];
  /** Supabase has no such rule and answers every site. */
  corsRules = true;
  /** Leaves the size out of its answers. */
  hideSize = false;
  /** Answers every request with status 500. */
  down = false;
  /** Upload links look this many minutes older than they are. */
  linkAge = 0;
  /** The most files in one page of a list. */
  pageSize = 1000;
  private readonly server = createServer((req, res) => { void this.answer(req, res).catch(() => res.destroy()); });

  async start(): Promise<this> {
    await new Promise<void>((done) => this.server.listen(0, '127.0.0.1', done));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    return this;
  }
  stop() { this.server.closeAllConnections(); return new Promise((done) => this.server.close(done)); }
  reset() { this.files.clear(); this.requests.length = 0; Object.assign(this, { hasBucket: true, origins: ['*'], corsRules: true, hideSize: false, down: false, linkAge: 0, pageSize: 1000 }); }
  /** Every setting the app needs. */
  env() { return { STORAGE_ENDPOINT: this.url, ...FakeStorage.settings }; }
  add(key: string, bytes: Uint8Array, changedAt = new Date()) { this.files.set(key, { bytes: Buffer.from(bytes), type: 'application/pdf', changedAt }); }
  keys() { return [...this.files.keys()]; }
  /** The requests made: "GET reports/uploads/x.pdf". */
  calls() { return this.requests.map((r) => `${r.method} ${r.path}`); }

  private check(req: IncomingMessage, url: URL, body: Buffer) {
    const settings = FakeStorage.settings, header = req.headers.authorization, query = url.searchParams;
    const link = query.has('X-Amz-Signature');
    const part = (name: string) => new RegExp(`${name}=([^,\\s]+)`).exec(header ?? '')?.[1] ?? '';
    const [credential, signed, given, time] = link ? ['Credential', 'SignedHeaders', 'Signature', 'Date'].map((n) => query.get(`X-Amz-${n}`) ?? '') : [part('Credential'), part('SignedHeaders'), part('Signature'), String(req.headers['x-amz-date'] ?? '')];
    if (!credential) throw new Refusal(403, 'AccessDenied');
    const [id, day, region, service, end] = credential.split('/');
    if (id !== settings.STORAGE_ACCESS_KEY_ID) throw new Refusal(403, 'InvalidAccessKeyId');
    if (region !== settings.STORAGE_REGION || service !== 's3' || end !== 'aws4_request' || !time.startsWith(day)) throw new Refusal(400, 'AuthorizationHeaderMalformed');
    if (link ? ageOf(time) + this.linkAge * LINK_MINUTE > Number(query.get('X-Amz-Expires')) * 1000 : Math.abs(ageOf(time)) > 15 * LINK_MINUTE) throw new Refusal(403, link ? 'AccessDenied' : 'RequestTimeTooSkewed');
    const names = signed.split(';');
    // Everything that starts with x-amz- must be signed, and so must the address.
    if (!names.includes('host') || Object.keys(req.headers).some((h) => h.startsWith('x-amz-') && !names.includes(h))) throw new Refusal(403, 'AccessDenied');
    const payload = link ? 'UNSIGNED-PAYLOAD' : String(req.headers['x-amz-content-sha256']);
    if (!link && payload !== sha256(body)) throw new Refusal(400, 'XAmzContentSHA256Mismatch');
    const request = [
      req.method, url.pathname.split('/').map((p) => strict(decodeURIComponent(p))).join('/'),
      [...query].filter(([k]) => k !== 'X-Amz-Signature').map(([k, v]) => `${strict(k)}=${strict(v)}`).sort().join('&'),
      ...names.map((n) => `${n}:${String(req.headers[n] ?? '').trim()}`), '', signed, payload,
    ].join('\n');
    const key = [day, region, service, end].reduce<string | Buffer>((k, text) => hmac(k, text), `AWS4${settings.STORAGE_SECRET_ACCESS_KEY}`);
    if (hmac(key, `AWS4-HMAC-SHA256\n${time}\n${day}/${region}/s3/aws4_request\n${sha256(request)}`).toString('hex') !== given) throw new Refusal(403, 'SignatureDoesNotMatch');
  }

  private async answer(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url!, this.url), { origin } = req.headers;
    const allowed = Boolean(origin && (!this.corsRules || this.origins?.some((o) => o === '*' || o === origin)));
    const cors: Record<string, string> = allowed ? { 'access-control-allow-origin': origin! } : {};
    if (req.method === 'OPTIONS') { res.writeHead(allowed ? 200 : 403, { ...cors, 'access-control-allow-methods': 'PUT', 'access-control-allow-headers': 'content-type' }); return res.end(); }
    const parts: Buffer[] = [];
    for await (const part of req) parts.push(part as Buffer);
    const body = Buffer.concat(parts), path = decodeURIComponent(url.pathname).slice(1);
    this.requests.push({ method: req.method!, path: path + (url.searchParams.has('cors') ? '?cors' : ''), body });
    const send = (status: number, type: string, content: string | Buffer = '') => { res.writeHead(status, { ...cors, 'content-type': type, ...(this.hideSize ? {} : { 'content-length': Buffer.byteLength(content) }) }); res.end(content); };
    const xml = (status: number, content: string) => send(status, 'application/xml', `<?xml version="1.0" encoding="UTF-8"?>\n${content}`);
    try {
      if (this.down) throw new Refusal(500, 'InternalError');
      this.check(req, url, body);
      const [bucket, ...rest] = path.split('/'), key = rest.join('/');
      if (bucket !== FakeStorage.settings.STORAGE_BUCKET || !this.hasBucket) throw new Refusal(404, 'NoSuchBucket');
      if (!key && url.searchParams.has('cors')) {
        if (!this.corsRules) throw new Refusal(501, 'NotImplemented');
        if (req.method === 'GET') { if (!this.origins) throw new Refusal(404, 'NoSuchCORSConfiguration'); return xml(200, `<CORSConfiguration><CORSRule>${this.origins.map((o) => `<AllowedOrigin>${o}</AllowedOrigin>`).join('')}<AllowedMethod>PUT</AllowedMethod></CORSRule></CORSConfiguration>`); }
        if (req.headers['content-md5'] !== createHash('md5').update(body).digest('base64')) throw new Refusal(400, 'BadDigest');
        this.origins = [...body.toString().matchAll(/<AllowedOrigin>([^<]+)</g)].map((m) => m[1]);
        return xml(200, '');
      }
      if (!key && req.method === 'GET' && url.searchParams.get('list-type') === '2') {
        const after = url.searchParams.get('continuation-token');
        const all = this.keys().filter((k) => k.startsWith(url.searchParams.get('prefix') ?? '') && (!after || k > Buffer.from(after, 'base64').toString())).sort();
        const page = all.slice(0, this.pageSize), more = all.length > page.length;
        return xml(200, `<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><IsTruncated>${more}</IsTruncated>${page.map((k) => `<Contents><Key>${escape(k)}</Key><LastModified>${this.files.get(k)!.changedAt.toISOString()}</LastModified><ETag>&quot;x&quot;</ETag><Size>${this.files.get(k)!.bytes.byteLength}</Size></Contents>`).join('')}${more ? `<NextContinuationToken>${Buffer.from(page.at(-1)!).toString('base64')}</NextContinuationToken>` : ''}</ListBucketResult>`);
      }
      if (!key) throw new Refusal(501, 'NotImplemented');
      if (req.method === 'PUT') { this.files.set(key, { bytes: body, type: req.headers['content-type'] ?? '', changedAt: new Date() }); return send(200, 'text/plain'); }
      if (req.method === 'DELETE') { this.files.delete(key); res.writeHead(204, cors); return res.end(); }
      const file = this.files.get(key);
      if (!file) throw new Refusal(404, 'NoSuchKey');
      return send(200, file.type, file.bytes);
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      return xml(error.status, `<Error><Code>${error.code}</Code><Message>${error.code}</Message><Resource>${escape(path)}</Resource></Error>`);
    }
  }
}
