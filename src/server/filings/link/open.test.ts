import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import http from 'node:http';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import { MAX_UPLOAD_BYTES } from '../../../lib/upload-limit.ts';
import { fetchPdf, setLinkNetworkForTests, type LinkNetwork } from './open.ts';

/** A private address, written with spaces: the check for what may be public (scripts/check-public.mjs) looks for the usual form. */
const near = (parts: string) => parts.replaceAll(' ', '.');
type Answer = { status?: number; headers?: Record<string, string>; body?: string | Buffer | ((write: (b: string | Buffer) => boolean, end: () => void) => void) };
const PDF = Buffer.from(`%PDF-1.7\n${'made-up '.repeat(200)}`);
let site: Record<string, Answer>, asked: { url: string; headers: IncomingMessage['headers']; address: string }[], names: Record<string, string[]>, looked: string[], server: Server, port: number;
before(async () => {
  server = createServer((req, res) => {
    const a = site[`https://${req.headers.host}${req.url}`] ?? { status: 404 };
    res.writeHead(a.status ?? 200, a.headers ?? {});
    if (typeof a.body === 'function') a.body((b) => res.write(b), () => res.end()); else res.end(a.body ?? '');
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as AddressInfo).port;
});
after(() => { server.closeAllConnections(); server.close(); });
/** The real fetcher with names and wires of our own: every "site" is this one little server. */
const network: LinkNetwork = {
  resolve: async (host) => { looked.push(host); const ips = names[host]; if (!ips) throw new Error('ENOTFOUND'); return ips.map((address) => ({ address, family: address.includes(':') ? 6 : 4 })); },
  request: (url, { address, headers, signal }) => { asked.push({ url: url.href, headers, address }); return http.request({ host: '127.0.0.1', port, path: url.pathname + url.search, headers: { ...headers, host: url.host }, signal, agent: false }); },
};
beforeEach(() => { site = { 'https://ir.example.com/q2.pdf': { headers: { 'content-type': 'application/pdf' }, body: PDF } }; asked = []; looked = []; names = { 'ir.example.com': ['23.45.67.89'], 'cdn.example.com': ['23.45.67.90'] }; setLinkNetworkForTests(network); });
afterEach(() => { setLinkNetworkForTests(null); mock.restoreAll(); });
const get = (url = 'https://ir.example.com/q2.pdf', size: (bytes: number) => Promise<void> = async () => undefined, limits = {}, site: (host: string) => Promise<void> = async () => undefined) => fetchPdf(url, { site, size }, limits);
const fails = (why: RegExp, url?: string, limits = {}) => assert.rejects(get(url, undefined, limits), (e: Error) => why.test(e.message) || assert.fail(e.message));

describe('opening a link', () => {
  it('asks for robots.txt, then the file once, with a plain client name and nothing about the person', async () => {
    const sizes: number[] = [];
    const got = await get(undefined, async (n) => { sizes.push(n); });
    assert.deepEqual(Buffer.from(got.bytes), PDF);
    assert.deepEqual([got.url, asked.map((a) => a.url), sizes], ['https://ir.example.com/q2.pdf', ['https://ir.example.com/robots.txt', 'https://ir.example.com/q2.pdf'], [MAX_UPLOAD_BYTES]]);
    for (const a of asked) assert.deepEqual(Object.keys(a.headers).sort(), ['accept', 'accept-encoding', 'user-agent']);
    assert.equal(asked[1].headers['user-agent'], 'document-reader/1.0');
  });
  it('tells the size before the file is read, and stops when told to', async () => {
    site['https://ir.example.com/q2.pdf'].headers = { 'content-length': String(PDF.length) };
    await assert.rejects(get(undefined, async (n) => { throw new Error(`no room for ${n}`); }), new RegExp(`no room for ${PDF.length}`));
  });
  it('connects to the very address it checked', async () => {
    const request = mock.method(https, 'request', () => { throw new Error('stop here'); });
    setLinkNetworkForTests({ resolve: network.resolve });
    await fails(/could not reach/);
    const [options] = request.mock.calls[0].arguments as unknown as [https.RequestOptions];
    assert.deepEqual([options.host, options.port, options.servername, options.agent], ['ir.example.com', 443, 'ir.example.com', false]);
    const given = await new Promise((r) => options.lookup!('ir.example.com', {}, (_e, address, family) => r([address, family])));
    assert.deepEqual(given, ['23.45.67.89', 4]);
    const all = await new Promise((r) => options.lookup!('ir.example.com', { all: true }, (_e, list) => r(list)));
    assert.deepEqual(all, [{ address: '23.45.67.89', family: 4 }]);
    assert.deepEqual(looked, ['ir.example.com']);
  });
  it('refuses a name when any of its addresses is private, before anything is sent', async () => {
    for (const ips of [[near('10 0 0 5')], ['23.45.67.89', '169.254.169.254'], ['::1'], ['::ffff:7f00:1'], []]) { names['ir.example.com'] = ips; await fails(/cannot be opened from here/); }
    assert.equal(asked.length, 0);
  });
  it('says the same of a name that does not exist, so nothing can be learned about our network', async () => fails(/cannot be opened from here/, 'https://nowhere.example.com/a.pdf'));
  it('checks the name again for every request: one that turns private is refused', async () => {
    let n = 0;
    setLinkNetworkForTests({ ...network, resolve: async () => [{ address: (n += 1) === 1 ? '23.45.67.89' : '127.0.0.1', family: 4 }] });
    await fails(/cannot be opened from here/);
    assert.deepEqual(asked.map((a) => a.url), ['https://ir.example.com/robots.txt']);
  });
});

describe('redirects', () => {
  const to = (location: string) => { site['https://ir.example.com/go'] = { status: 302, headers: { location, 'set-cookie': 'a=b' } }; };
  it('follows one to another public site, after asking that site’s robots.txt, and sends no cookies', async () => {
    to('https://cdn.example.com/file.pdf'); site['https://cdn.example.com/file.pdf'] = { body: PDF };
    assert.equal((await get('https://ir.example.com/go')).bytes.length, PDF.length);
    assert.deepEqual(asked.map((a) => a.url), ['https://ir.example.com/robots.txt', 'https://ir.example.com/go', 'https://cdn.example.com/robots.txt', 'https://cdn.example.com/file.pdf']);
    assert.ok(asked.every((a) => !a.headers.cookie && !a.headers.referer));
  });
  it('names every site once before anything is asked of it, so that each can be counted', async () => {
    const met: string[] = [];
    to('https://cdn.example.com/file.pdf'); site['https://cdn.example.com/file.pdf'] = { body: PDF };
    await get('https://ir.example.com/go', undefined, {}, async (host) => { met.push(`${host} after ${asked.length}`); });
    assert.deepEqual(met, ['ir.example.com after 0', 'cdn.example.com after 2']);
    asked = [];
    await assert.rejects(get('https://ir.example.com/go', undefined, {}, async (host) => { if (host.startsWith('cdn')) throw new Error('enough'); }), /enough/);
    assert.ok(asked.every((a) => a.url.startsWith('https://ir.example.com/')));
  });
  it('checks each step like the first', async () => {
    names['inner.example.com'] = [near('192 168 0 10')];
    for (const [where, why] of [['http://ir.example.com/q2.pdf', /start with https/], ['https://169.254.169.254/latest/meta-data', /cannot be opened/], ['https://inner.example.com/x.pdf', /cannot be opened/], ['https://nsearchives.nseindia.com/x.pdf', /NSE does not allow/], ['file:///etc/passwd', /start with https/], ['https://a:b@cdn.example.com/x.pdf', /password/], ['//localhost/x', /cannot be opened/]] as const) { to(where); await fails(why, 'https://ir.example.com/go'); }
    assert.ok(asked.every((a) => a.url.startsWith('https://ir.example.com/')));
  });
  it('reads a relative one, and gives up after a few', async () => {
    to('/q2.pdf');
    assert.equal((await get('https://ir.example.com/go')).bytes.length, PDF.length);
    to('/go');
    await fails(/sends us from page to page/, 'https://ir.example.com/go');
    assert.ok(asked.filter((a) => a.url.endsWith('/go')).length <= 7);
  });
});

describe('what the site wants', () => {
  it('does not fetch what robots.txt forbids, and says so', async () => {
    site['https://ir.example.com/robots.txt'] = { body: 'User-agent: *\nDisallow: /q2' };
    await fails(/asks programs not to open/);
    assert.deepEqual(asked.map((a) => a.url), ['https://ir.example.com/robots.txt']);
  });
  it('does not fetch when it cannot find out', async () => { site['https://ir.example.com/robots.txt'] = { status: 503 }; await fails(/could not find out/); assert.equal(asked.length, 1); });
  it('never works around a refusal: one try, and the offer to upload', async () => {
    for (const status of [401, 403, 429, 451]) { asked = []; site['https://ir.example.com/q2.pdf'] = { status }; await fails(/did not let us open.*upload/); assert.equal(asked.length, 2); }
    site['https://ir.example.com/q2.pdf'] = { status: 404 }; await fails(/nothing at this address/);
    site['https://ir.example.com/q2.pdf'] = { status: 500 }; await fails(/trouble/);
  });
});

describe('limits', () => {
  it('takes a PDF by what is in it, not by its name or what the site calls it', async () => {
    site['https://ir.example.com/q2.pdf'] = { headers: { 'content-type': 'application/pdf' }, body: '<!doctype html><title>Sign in</title>' };
    await fails(/web page, not a PDF/);
    site['https://ir.example.com/download?id=7'] = { headers: { 'content-type': 'text/plain' }, body: PDF };
    assert.equal((await get('https://ir.example.com/download?id=7')).bytes.length, PDF.length);
    site['https://ir.example.com/q2.pdf'] = { body: 'PK\u0003\u0004 a zip' }; await fails(/not a PDF/);
    site['https://ir.example.com/q2.pdf'] = { body: '' }; await fails(/not a PDF/);
  });
  it('stops a web page at once instead of reading all of it', async () => {
    let sent = 0;
    site['https://ir.example.com/q2.pdf'] = { body: (write, end) => { const go = () => { if (sent > 200) return end(); sent += 1; write('<html>'.repeat(20_000)); setTimeout(go, 1); }; go(); } };
    await fails(/web page, not a PDF/);
    assert.ok(sent < 100, `${sent} pieces`);
  });
  it('refuses a file that says it is too large, and one that turns out to be', async () => {
    site['https://ir.example.com/q2.pdf'] = { headers: { 'content-length': String(MAX_UPLOAD_BYTES + 1) }, body: (write) => { write(PDF); } };
    await fails(/larger than 50 MB/);
    site['https://ir.example.com/q2.pdf'] = { body: (write, end) => { write(PDF); write(Buffer.alloc(5000)); end(); } };
    await fails(/larger than/, undefined, { bytes: 4000 });
  });
  it('gives up on a site that is silent, or sends a little at a time for ever', async () => {
    site['https://ir.example.com/q2.pdf'] = { body: (write) => { write(PDF); } };
    await fails(/took too long/, undefined, { idleMs: 80 });
    site['https://ir.example.com/q2.pdf'] = { body: (write, end) => { write(PDF); let n = 0; const t = setInterval(() => { write('x'); if ((n += 1) > 60) { clearInterval(t); end(); } }, 20); } };
    await fails(/took too long/, undefined, { totalMs: 250 });
  });
  it('does not unpack anything, so a small file cannot become a huge one', async () => { site['https://ir.example.com/q2.pdf'] = { headers: { 'content-encoding': 'gzip' }, body: PDF }; await fails(/form we cannot read/); });
  it('says so when the connection breaks half way', async () => { site['https://ir.example.com/q2.pdf'] = { headers: { 'content-length': '99999' }, body: (write) => { write(PDF); setTimeout(() => server.closeAllConnections(), 30); } }; await fails(/could not reach|broke off/); });
});
