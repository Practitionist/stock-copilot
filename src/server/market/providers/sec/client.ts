import 'server-only';
import { env } from '@/server/env';
import { AppError } from '@/server/lib/errors';

const HOSTS = new Set(['data.sec.gov', 'www.sec.gov']);
const MIN_GAP_MS = 1000 / 8; // SEC allows 10 requests a second; we stay at 8.
const TIMEOUT_MS = 30_000;
const MAX_REDIRECTS = 3;

/** Refuses anything that is not plain https to an SEC host, so no stored or redirected URL can reach our own network. */
export function assertSecUrl(raw: string | URL): URL {
  let url: URL;
  try { url = new URL(raw); } catch { throw new AppError('INVALID_INPUT', 'That document address is not valid.'); }
  if (url.protocol !== 'https:' || !HOSTS.has(url.hostname) || url.port !== '' || url.username || url.password)
    throw new AppError('INVALID_INPUT', 'Documents can only be fetched from the SEC website.');
  return url;
}

// Per process. Bulk refreshes run one company at a time, so instances do not add up past the SEC limit.
let nextSlot = 0;
async function takeSlot() {
  const now = Date.now();
  const at = Math.max(now, nextSlot);
  nextSlot = at + MIN_GAP_MS;
  if (at > now) await new Promise((r) => setTimeout(r, at - now));
}

export class SecRefusedError extends Error {
  constructor() { super('The SEC refused the request. SEC_USER_AGENT must name the company and a contact address, and stay under 10 requests a second.'); this.name = 'SecRefusedError'; }
}

type Fetcher = (url: URL, init: RequestInit) => Promise<Response>;
let fetcher: Fetcher = (url, init) => fetch(url, init);
/** For tests, and for seeding from recorded responses without a network. Pass null to go back to the real site. */
export function setSecFetcher(next: Fetcher | null) { fetcher = next ?? ((url, init) => fetch(url, init)); }

async function readCapped(res: Response, maxBytes: number): Promise<Uint8Array> {
  if (Number(res.headers.get('content-length') ?? 0) > maxBytes) { await res.body?.cancel(); throw new Error('SEC response is larger than allowed'); }
  const parts: Uint8Array[] = [];
  let size = 0;
  const reader = res.body?.getReader();
  if (!reader) return new Uint8Array();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) { await reader.cancel(); throw new Error('SEC response is larger than allowed'); }
    parts.push(value);
  }
  return Buffer.concat(parts);
}

/** Returns null for 404. Retries only what is worth retrying; a 403 is the SEC's answer and is never worked around. */
export async function secFetch(raw: string, maxBytes: number): Promise<Uint8Array | null> {
  for (let attempt = 0; ; attempt += 1) {
    let url = assertSecUrl(raw);
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      await takeSlot();
      const res = await fetcher(url, { headers: { 'user-agent': env().SEC_USER_AGENT, 'accept-encoding': 'gzip, deflate' }, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (res.status >= 300 && res.status < 400) {
        const to = res.headers.get('location');
        await res.body?.cancel();
        if (!to) throw new Error('SEC redirect without a target');
        url = assertSecUrl(new URL(to, url));
        continue;
      }
      if (res.ok) return readCapped(res, maxBytes);
      await res.body?.cancel();
      if (res.status === 404) return null;
      if (res.status === 403) throw new SecRefusedError();
      if ((res.status === 429 || res.status >= 500) && attempt < 3) break;
      throw new Error(`SEC request failed with status ${res.status}`);
    }
    if (attempt >= 3) throw new Error('SEC request failed after retries');
    await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
  }
}

export async function secJson(url: string): Promise<unknown> {
  const bytes = await secFetch(url, 80 * 1024 * 1024);
  return bytes ? JSON.parse(new TextDecoder().decode(bytes)) : null;
}
