import { randomUUID } from 'node:crypto';
import { createOTP } from '@better-auth/utils/otp';
import { base32 } from '@better-auth/utils/base32';

/** Integration tests may only ever touch the local test database. Set before anything reads the environment. */
const url = process.env.TEST_DATABASE_URL ?? '';
if (!url || !['localhost', '127.0.0.1', 'postgres'].includes(new URL(url).hostname)) throw new Error('TEST_DATABASE_URL must point at a local database.');
export const ORIGIN = 'http://localhost:3000';
Object.assign(process.env, {
  NODE_ENV: 'test', DATABASE_URL: url, NEXT_PUBLIC_APP_URL: ORIGIN,
  RAZORPAY_KEY_ID: 'rzp_test_fixture', RAZORPAY_SECRET: 'fixture-secret', RAZORPAY_WEBHOOK_SECRET: 'fixture-webhook-secret',
});
process.env.BETTER_AUTH_SECRET ??= 'integration-test-secret-0123456789abcdef';
for (const name of ['SEBI_RA_REGISTRATION', 'AUTH_EMAIL_ENABLED', 'RESEND_API_KEY', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'STORAGE_ENDPOINT', 'STORAGE_REGION', 'STORAGE_BUCKET', 'STORAGE_ACCESS_KEY_ID', 'STORAGE_SECRET_ACCESS_KEY', 'AI_GATEWAY_API_KEY', 'VERCEL_OIDC_TOKEN', 'LANGFUSE_PUBLIC_KEY', 'LANGFUSE_SECRET_KEY', 'SENTRY_DSN', 'INDIA_VENDOR_BASE_URL', 'INDIA_VENDOR_API_KEY', 'INSTRUMENT_LIST_SOURCE', 'PREVIEW_URLS']) delete process.env[name];

/** Any network call a test did not plan for is a failure. */
type Fetch = typeof fetch;
const realFetch = globalThis.fetch;
/** Only a server that a test started itself, on 127.0.0.1, can be reached. */
export const blockNetwork = () => { globalThis.fetch = (async (input: Parameters<Fetch>[0], init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  if (/^http:\/\/127\.0\.0\.1:\d+\//.test(url)) return realFetch(input, init);
  throw new Error(`Unplanned network call: ${url}`);
}) as Fetch; };
blockNetwork();

const jar = (cookies: Map<string, string>) => [...cookies].map(([k, v]) => `${k}=${v}`).join('; ');
let nextIp = 1;

/** A browser: keeps cookies, sends an Origin, has its own address so rate limits do not leak between tests. */
export class Browser {
  readonly cookies = new Map<string, string>();
  readonly ip = `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${nextIp++ % 250}`;
  request(path: string, method = 'GET', body?: unknown, headers: Record<string, string> = {}): Request {
    return new Request(`${ORIGIN}${path}`, {
      method, headers: { origin: ORIGIN, host: 'localhost:3000', 'x-forwarded-for': this.ip, ...(this.cookies.size ? { cookie: jar(this.cookies) } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async auth(path: string, body?: unknown, method = 'POST') {
    const { handleAuth } = await import('@/server/auth/handler');
    const response = await handleAuth(this.request(`/api/auth${path}`, method, body));
    for (const line of response.headers.getSetCookie()) {
      const [pair, ...attributes] = line.split(';');
      const [name, value] = [pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1)];
      if (attributes.some((a) => /max-age=0$/i.test(a.trim()))) this.cookies.delete(name); else this.cookies.set(name, value);
    }
    const text = await response.text();
    return { status: response.status, body: (text ? JSON.parse(text) : null) as Record<string, unknown> | null };
  }
  get headers() { return new Headers({ cookie: jar(this.cookies) }); }
}

export const PASSWORD = 'correct horse battery 9';
export const uniqueEmail = (label = 'user') => `${label}-${randomUUID()}@example.test`;
export interface Person { browser: Browser; id: string; email: string }

export async function signUp(label = 'user', email = uniqueEmail(label)): Promise<Person> {
  const browser = new Browser();
  const { status, body } = await browser.auth('/sign-up/email', { name: 'Test Person', email, password: PASSWORD });
  if (status !== 200) throw new Error(`sign-up failed: ${status} ${JSON.stringify(body)}`);
  return { browser, email, id: (body!.user as { id: string }).id };
}

export async function totp(uri: string): Promise<string> {
  const secret = new TextDecoder().decode(base32.decode(new URL(uri).searchParams.get('secret')!));
  return createOTP(secret, { digits: 6, period: 30 }).totp();
}
export async function enableTwoFactor(person: Person): Promise<string> {
  const { body } = await person.browser.auth('/two-factor/enable', { password: PASSWORD });
  const uri = body!.totpURI as string;
  const verified = await person.browser.auth('/two-factor/verify-totp', { code: await totp(uri) });
  if (verified.status !== 200) throw new Error(`two-factor failed: ${JSON.stringify(verified.body)}`);
  return uri;
}
export async function signUpStaff(role: 'business_admin' | 'staff_engineer'): Promise<Person> {
  const { db } = await import('@/server/db');
  const person = await signUp(role);
  await db.user.update({ where: { id: person.id }, data: { role } });
  await enableTwoFactor(person);
  return person;
}

type Handler = (req: Request, segment: { params: Promise<Record<string, string>> }) => Promise<Response>;
/** Calls a route handler the way Next.js would. */
export async function call(handler: unknown, request: Request, params: Record<string, string> = {}) {
  const response = await (handler as Handler)(request, { params: Promise.resolve(params) });
  const text = await response.text();
  let body: unknown = text;
  try { body = JSON.parse(text); } catch { /* not JSON */ }
  return { status: response.status, headers: response.headers, body: body as Record<string, unknown> & { error?: { code: string; message: string; details?: unknown } } };
}

/** Plans, prices and packs with made-up amounts. */
export async function seedCatalogue() {
  const { db } = await import('@/server/db');
  const plans = [{ id: 'free', name: 'Free', rank: 0, quickPerMonth: 15, deepPerMonth: 0, thesisLimit: 2 }, { id: 'plus', name: 'Plus', rank: 1, quickPerMonth: 200, deepPerMonth: 3, thesisLimit: 15 }, { id: 'pro', name: 'Pro', rank: 2, quickPerMonth: 1000, deepPerMonth: 12, thesisLimit: 100 }];
  for (const p of plans) await db.plan.upsert({ where: { id: p.id }, update: p, create: p });
  const prices = [{ id: 't_plus_y', planId: 'plus', interval: 'YEAR', amountMinor: 120_000, razorpayPlanId: null }, { id: 't_plus_m', planId: 'plus', interval: 'MONTH', amountMinor: 12_000, razorpayPlanId: 'plan_fixture_plus' }, { id: 't_pro_y', planId: 'pro', interval: 'YEAR', amountMinor: 360_000, razorpayPlanId: null }, { id: 't_pro_m', planId: 'pro', interval: 'MONTH', amountMinor: 36_000, razorpayPlanId: null }];
  for (const p of prices) await db.planPrice.upsert({ where: { planId_interval_currency: { planId: p.planId, interval: p.interval, currency: 'INR' } }, update: { ...p, active: true }, create: { ...p, currency: 'INR' } });
  const packs = [{ id: 't_quick_5', name: '5 quick answers', unit: 'QUICK' as const, quantity: 5, currency: 'INR', amountMinor: 5_000 }, { id: 't_deep_2', name: '2 full reports', unit: 'DEEP' as const, quantity: 2, currency: 'INR', amountMinor: 9_000 }];
  for (const p of packs) await db.topupPack.upsert({ where: { id: p.id }, update: { ...p, active: true }, create: p });
}
export async function closeDb() { const { db } = await import('@/server/db'); await db.$disconnect(); }
