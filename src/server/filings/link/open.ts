import 'server-only';
import { lookup } from 'node:dns/promises';
import type { ClientRequest, IncomingMessage } from 'node:http';
import https from 'node:https';
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_MB } from '@/lib/upload-limit';
import { AppError } from '@/server/lib/errors';
import { checkAddress, isPublicAddress, NOT_OPEN } from './rules';
import { robotsAllow } from './robots';

/**
 * Fetches one PDF from an address a person gave us. The address, and that of every redirect, must be https and public.
 * A name is looked up once for each request, and the connection goes to the very address that was checked, so a name that
 * changes in between cannot lead inside. Nothing about the person is sent, and no cookie is kept.
 */
const AGENT = 'document-reader';
const HEADERS = { 'user-agent': `${AGENT}/1.0`, accept: 'application/pdf', 'accept-encoding': 'identity' };
const MOST_REDIRECTS = 5;
const ROBOTS_BYTES = 500 * 1024;
export interface LinkLimits { bytes: number; /** For everything together. */ totalMs: number; /** Without a sign of life. */ idleMs: number }
const LIMITS: LinkLimits = { bytes: MAX_UPLOAD_BYTES, totalMs: 90_000, idleMs: 15_000 };

interface Address { address: string; family: number }
export interface LinkNetwork {
  resolve(host: string): Promise<Address[]>;
  request?(url: URL, to: Address & { headers: Record<string, string>; signal: AbortSignal }): ClientRequest;
}
const REAL: Required<LinkNetwork> = {
  resolve: (host) => lookup(host, { all: true, verbatim: true }),
  request: (url, { address, family, headers, signal }) => https.request({
    host: url.hostname, port: 443, servername: url.hostname, path: url.pathname + url.search, method: 'GET', headers, signal, agent: false,
    lookup: (_host, options, done) => { if (options.all) done(null, [{ address, family }]); else done(null, address, family); },
  }),
};
let network: Required<LinkNetwork> = REAL;
/** Tests only. */
export function setLinkNetworkForTests(next: LinkNetwork | null) { network = next ? { ...REAL, ...next } : REAL; }

const say = (message: string) => new AppError('INVALID_INPUT', message);
const UPLOAD = 'Download the PDF in your browser and upload it here.';
const broken = (host: string) => new AppError('UNAVAILABLE', `We could not reach ${host}, or it broke off. Try again in a moment, or: ${UPLOAD}`);
const slow = (host: string) => new AppError('UNAVAILABLE', `${host} took too long to send this. Try again later, or: ${UPLOAD}`);

/** One request, without following anything. The caller reads or destroys the answer. */
async function ask(url: URL, limits: LinkLimits, signal: AbortSignal): Promise<IncomingMessage> {
  const found = await network.resolve(url.hostname).catch(() => []);
  if (signal.aborted) throw slow(url.hostname);
  if (!found.length || !found.every((a) => isPublicAddress(a.address))) throw say(NOT_OPEN);
  // Some hosts of ours have no way out over IPv6.
  const to = found.find((a) => a.family === 4) ?? found[0];
  return new Promise((resolve, reject) => {
    let request: ClientRequest, answer: IncomingMessage | null = null;
    try { request = network.request(url, { ...to, headers: { ...HEADERS }, signal }); } catch { return reject(broken(url.hostname)); }
    request.setTimeout(limits.idleMs, () => (answer ?? request).destroy(slow(url.hostname)));
    request.on('response', (r) => { answer = r; resolve(r); }).on('error', (e) => reject(e instanceof AppError ? e : signal.aborted ? slow(url.hostname) : broken(url.hostname))).end();
  });
}

/** Reads at most `most` bytes. `look` sees the first piece and may refuse it. */
async function read(response: IncomingMessage, host: string, most: number, signal: AbortSignal, look?: (start: Buffer) => void): Promise<{ bytes: Buffer; whole: boolean }> {
  const parts: Buffer[] = [];
  let size = 0, looked = false;
  try {
    for await (const part of response as AsyncIterable<Buffer>) {
      parts.push(part);
      size += part.length;
      if (look && !looked && size >= 5) { looked = true; look(Buffer.concat(parts)); }
      if (size > most) { response.destroy(); return { bytes: Buffer.concat(parts).subarray(0, most), whole: false }; }
    }
  } catch (e) { response.destroy(); throw e instanceof AppError ? e : signal.aborted ? slow(host) : broken(host); }
  if (look && !looked) look(Buffer.concat(parts));
  if (!response.complete) throw broken(host);
  return { bytes: Buffer.concat(parts), whole: true };
}

const isRedirect = (r: IncomingMessage) => [301, 302, 303, 307, 308].includes(r.statusCode ?? 0) && r.headers.location !== undefined;
async function follow(start: URL, limits: LinkLimits, signal: AbortSignal, allow: (url: URL) => Promise<void>): Promise<{ url: URL; response: IncomingMessage }> {
  let url = start;
  for (let step = 0; step <= MOST_REDIRECTS; step += 1) {
    await allow(url);
    const response = await ask(url, limits, signal);
    if (!isRedirect(response)) return { url, response };
    response.destroy();
    const { location } = response.headers;
    if (!URL.canParse(location!, url)) throw say(NOT_OPEN);
    url = checkAddress(new URL(location!, url).href);
  }
  throw say(`${url.hostname} sends us from page to page without an end. ${UPLOAD}`);
}

/** What a site's robots.txt says, asked once for each site. When a site is in trouble the answer is no, as the standard says. */
function robots(limits: LinkLimits, signal: AbortSignal, site: LinkHooks['site']): (url: URL) => Promise<void> {
  const known = new Map<string, string>(), met = new Set<string>();
  // Its robots.txt is the first thing asked of any site, so every site passes here before it hears from us.
  const meet = async ({ hostname }: URL) => { if (!met.has(hostname)) { met.add(hostname); await site(hostname); } };
  return async (url) => {
    const host = url.hostname;
    if (!known.has(host)) {
      const { response } = await follow(new URL('/robots.txt', url), limits, signal, meet);
      const status = response.statusCode ?? 0;
      if (status >= 500 || status < 200) { response.destroy(); throw new AppError('UNAVAILABLE', `We could not find out whether ${host} lets programs open its documents. ${UPLOAD}`); }
      if (status >= 300) response.destroy();
      known.set(host, status < 300 ? (await read(response, host, ROBOTS_BYTES, signal)).bytes.toString('utf8') : '');
    }
    if (!robotsAllow(known.get(host)!, AGENT, url.pathname + url.search)) throw say(`${host} asks programs not to open this address, so we did not. ${UPLOAD}`);
  };
}

function assertStart(start: Buffer, host: string) {
  if (start.subarray(0, 5).toString('latin1') === '%PDF-') return;
  if (/^\s*(?:<!doctype|<html|<\?xml|<head|<script)/i.test(start.toString('utf8', 0, 200).replace(/^\uFEFF/, ''))) throw say('This link opens a web page, not a PDF. Open it, find the PDF itself and copy that link.');
  throw say(`What ${host} sent is not a PDF. We can only read PDF files.`);
}

/** Each stops the work by throwing. */
export interface LinkHooks { /** Told each site once, before anything is asked of it, also those a redirect leads to. */ site(host: string): Promise<void>; /** Told the size, or the most it can be, before the file is read. */ size(bytes: number): Promise<void> }
/** `url` in the result is the address as it was given, cleaned. */
export async function fetchPdf(address: string, hooks: LinkHooks, over: Partial<LinkLimits> = {}): Promise<{ bytes: Uint8Array; url: string }> {
  const limits = { ...LIMITS, ...over }, signal = AbortSignal.timeout(limits.totalMs), given = checkAddress(address);
  const { url, response } = await follow(given, limits, signal, robots(limits, signal, hooks.site));
  const host = url.hostname, status = response.statusCode ?? 0;
  try {
    if ([401, 403, 407, 429, 451].includes(status)) throw say(`${host} did not let us open this document. We do not work around that. ${UPLOAD}`);
    if (status === 404 || status === 410) throw say('There is nothing at this address. Check the link, or upload the file.');
    if (status !== 200) throw new AppError('UNAVAILABLE', `${host} has trouble sending this just now. Try again later, or: ${UPLOAD}`);
    if (response.headers['content-encoding'] && response.headers['content-encoding'] !== 'identity') throw say(`${host} sent this in a form we cannot read. ${UPLOAD}`);
    const size = Number(response.headers['content-length'] ?? NaN), tooLarge = () => say(`This file is larger than ${over.bytes ? `${limits.bytes} bytes` : `${MAX_UPLOAD_MB} MB`}. We cannot read it.`);
    if (size > limits.bytes) throw tooLarge();
    await hooks.size(Number.isFinite(size) ? size : limits.bytes);
    const { bytes, whole } = await read(response, host, limits.bytes, signal, (start) => assertStart(start, host));
    if (!whole) throw tooLarge();
    return { bytes: new Uint8Array(bytes), url: given.href };
  } finally { response.destroy(); }
}
