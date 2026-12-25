#!/usr/bin/env node
/**
 * Uses a deployed site the way a person would: node tests/smoke/preview.mjs <https://site> [commit]
 * With a commit, it first waits for that build. The account it creates is deleted at the end. It stops unless the site says it
 * is a preview, or runs on this computer. VERCEL_AUTOMATION_BYPASS_SECRET opens a preview that Vercel keeps private.
 */
import { randomBytes } from 'node:crypto';

const [base, commit = ''] = process.argv.slice(2);
if (!base) throw new Error('Give the address of the deployed site.');
const { origin, hostname, protocol } = new URL(base);
// The secret opens every preview of the project, so it is sent to Vercel's own addresses and nowhere else.
const secret = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
const pass = secret && protocol === 'https:' && hostname.endsWith('.vercel.app') ? { 'x-vercel-protection-bypass': secret } : {};
const jar = new Map();

const NOT_CONNECTED = 'connected to its database yet';
/** A preview may be built before it has a database. Then its public pages must open and everything else must say why it does not. */
async function withoutDatabase() {
  console.log('This preview has NO DATABASE. Checking its public pages, and that everything else says so.');
  for (const path of ['/', '/pricing', '/methodology', '/legal/terms']) if (!(await hit(path)).includes(NOT_CONNECTED)) throw new Error(`${path} does not say that there is no database`);
  for (const path of ['/companies', '/companies/NASDAQ/AAPL', '/screener', '/s/any', '/login', '/signup']) if (!(await hit(path, { want: 503 })).includes(NOT_CONNECTED)) throw new Error(`${path} does not say why it is closed`);
  await hit('/start', { method: 'POST', body: {}, want: 503 });
  for (const [path, options] of [['/api/search?q=apple', {}], ['/api/auth/sign-up/email', { method: 'POST', body: { name: 'Smoke Test', email: 'smoke@example.test', password: 'not-a-password' } }]]) {
    if (JSON.parse(await hit(path, { ...options, want: 503 })).error?.code !== 'UNAVAILABLE') throw new Error(`${path} does not give the usual error`);
  }
  if (jar.size) throw new Error('The site kept something it cannot save');
  console.log(`${process.env.GITHUB_ACTIONS ? '::warning title=No database::' : ''}Only the public pages of this preview work. No database is connected, so companies, search, sign-up and saving were NOT tested. Connect one and deploy again.`);
}

async function hit(path, { method = 'GET', body, want = 200 } = {}) {
  const res = await fetch(origin + path, {
    method, redirect: 'manual', signal: AbortSignal.timeout(30_000),
    headers: { ...pass, origin, cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined,
  });
  for (const line of res.headers.getSetCookie()) { const [pair] = line.split(';'); const at = pair.indexOf('='); jar.set(pair.slice(0, at), pair.slice(at + 1)); }
  const text = await res.text();
  if (res.status !== want) throw new Error(`${method} ${path}: expected ${want}, got ${res.status}. ${text.slice(0, 200)}`);
  console.log(`ok  ${method} ${path}`);
  return text;
}

let connected = true;
const deadline = Date.now() + (commit ? 10 * 60_000 : 0);
for (;;) {
  const health = await fetch(`${origin}/api/health`, { headers: pass, redirect: 'manual', signal: AbortSignal.timeout(20_000) }).then(async (r) => ({ status: r.status, ...(await r.json().catch(() => ({}))) })).catch(() => ({ status: 0 }));
  if ([302, 307, 401, 403].includes(health.status)) throw new Error('Vercel keeps this preview private. Create a bypass secret in the project\'s Deployment Protection settings and save it in this repository as VERCEL_AUTOMATION_BYPASS_SECRET.');
  if ((!commit || (health.commit && commit.startsWith(health.commit)))) {
    if ((health.ok || health.database === 'not_set') && !health.preview && hostname !== 'localhost') throw new Error('This is not a preview. Refusing to create accounts on it.');
    if (health.ok) break;
    if (health.database === 'not_set') { connected = false; break; }
    throw new Error(`The site is up but not working: database ${health.database ?? 'unknown'}`);
  }
  if (Date.now() > deadline) throw new Error('The build for this commit did not appear in 10 minutes. Check the build log on Vercel.');
  await new Promise((r) => setTimeout(r, 15_000));
}
if (!connected) { await withoutDatabase(); process.exit(0); }
console.log('ok  healthy');

for (const path of ['/', '/companies', '/companies/NASDAQ/AAPL', '/pricing', '/methodology', '/login', '/signup']) await hit(path);
if (!(await hit('/api/search?q=apple')).includes('AAPL') || !(await hit('/api/search?q=hdfc%20bank')).includes('HDFCBANK')) throw new Error('Search did not find HDFC Bank');

const person = { name: 'Smoke Test', email: `smoke-${randomBytes(6).toString('hex')}@example.test`, password: randomBytes(12).toString('hex') };
await hit('/api/auth/sign-up/email', { method: 'POST', body: person });
try {
  await hit('/api/account/onboarding', { method: 'POST', body: { market: 'US', explainLevel: 'PLAIN', acceptTerms: true, aiProcessing: false, emailUpdates: false } });
  await hit('/ask');
  const thesis = JSON.parse(await hit('/api/theses', { method: 'POST', want: 201, body: { instrumentId: 'NASDAQ:AAPL', title: 'Smoke test', summary: '', claims: [{ kind: 'METRIC', text: 'Margin above 20%', metricKey: 'operating_margin', operator: 'GTE', threshold: 20, periodType: 'ANNUAL' }] } }));
  if (!(await hit(`/theses/${thesis.id}`)).includes('Smoke test')) throw new Error('The thesis page does not show the thesis');
} finally {
  await hit('/api/privacy/erase', { method: 'POST', body: { confirm: 'DELETE MY ACCOUNT', password: person.password } });
}
console.log('The deployed site works.');
