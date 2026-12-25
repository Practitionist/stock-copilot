import 'server-only';
import { createHash, createHmac } from 'node:crypto';

/**
 * AWS Signature Version 4 for S3, which Neon, Supabase, Cloudflare and Amazon all accept:
 * https://docs.aws.amazon.com/AmazonS3/latest/API/sig-v4-authenticating-requests.html
 * Our own, because the AWS SDK is several megabytes for these fifty lines. Tested against Amazon's published examples.
 */
export interface S3Keys { region: string; accessKeyId: string; secretAccessKey: string }
type Headers = Record<string, string>;

export const encodePart = (text: string) => encodeURIComponent(text).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const sha256 = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex');
const hmac = (key: string | Buffer, text: string) => createHmac('sha256', key).update(text).digest();
const stamp = (now: Date) => now.toISOString().replace(/[-:]|\.\d{3}/g, '');
const scopeOf = (time: string, { region }: S3Keys) => `${time.slice(0, 8)}/${region}/s3/aws4_request`;
const names = (headers: Headers) => Object.keys(headers).sort().join(';');

/** Puts the query in the order and spelling that is signed, so what is sent is what was signed. */
function tidyQuery(url: URL) { url.search = [...url.searchParams].map(([k, v]) => `${encodePart(k)}=${encodePart(v)}`).sort().join('&'); }

/** `headers` have lower-case names. The path of `url` is already encoded with encodePart. */
function signature(keys: S3Keys, method: string, url: URL, headers: Headers, payload: string, time: string): string {
  const lines = Object.keys(headers).sort().map((name) => `${name}:${headers[name].trim()}\n`).join('');
  const request = [method, url.pathname, url.search.slice(1), lines, names(headers), payload].join('\n');
  const day = hmac(`AWS4${keys.secretAccessKey}`, time.slice(0, 8));
  const key = hmac(hmac(hmac(day, keys.region), 's3'), 'aws4_request');
  return hmac(key, ['AWS4-HMAC-SHA256', time, scopeOf(time, keys), sha256(request)].join('\n')).toString('hex');
}

/** The headers to send with a request from our server. Changes `url` to the spelling that was signed. */
export function signedHeaders(keys: S3Keys, method: string, url: URL, extra: Headers = {}, body: string | Uint8Array = '', now = new Date()): Headers {
  tidyQuery(url);
  const time = stamp(now), payload = sha256(body);
  const headers = { ...extra, 'x-amz-content-sha256': payload, 'x-amz-date': time };
  const all = { ...headers, host: url.host };
  return { ...headers, authorization: `AWS4-HMAC-SHA256 Credential=${keys.accessKeyId}/${scopeOf(time, keys)},SignedHeaders=${names(all)},Signature=${signature(keys, method, url, all, payload, time)}` };
}

/** A link that does one thing for whoever holds it, until it ends. The request must carry exactly these `headers`. */
export function signedLink(keys: S3Keys, method: string, at: URL, headers: Headers, seconds: number, now = new Date()): string {
  const url = new URL(at), time = stamp(now), all = { ...headers, host: url.host };
  const query = { 'X-Amz-Algorithm': 'AWS4-HMAC-SHA256', 'X-Amz-Credential': `${keys.accessKeyId}/${scopeOf(time, keys)}`, 'X-Amz-Date': time, 'X-Amz-Expires': String(seconds), 'X-Amz-SignedHeaders': names(all) };
  for (const [name, value] of Object.entries(query)) url.searchParams.set(name, value);
  tidyQuery(url);
  return `${url}&X-Amz-Signature=${signature(keys, method, url, all, 'UNSIGNED-PAYLOAD', time)}`;
}
