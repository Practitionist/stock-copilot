import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { scryptSync } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { NextRequest } from 'next/server';
import { Browser, PASSWORD, call, closeDb, enableTwoFactor, seedCatalogue, signUp, totp, uniqueEmail } from './auth.support.ts';
import { SIGNUPS_PER_EMAIL, SIGNUPS_PER_NETWORK, getAuth } from '@/server/auth/auth';
import { getIdentity, getSessionUser } from '@/server/auth/session';
import { proxy } from '@/proxy';
import { db } from '@/server/db';
import * as accountRoute from '@/app/api/account/route';
import * as onboardingRoute from '@/app/api/account/onboarding/route';
import * as preferencesRoute from '@/app/api/account/preferences/route';
import * as kpiRoute from '@/app/api/admin/kpis/route';

before(seedCatalogue);
after(closeDb);
const passwordOf = async (userId: string) => (await db.account.findFirstOrThrow({ where: { userId, providerId: 'credential' } })).password!;

describe('sign-up', () => {
  it('works without email verification and creates an investor', async () => {
    const p = await signUp();
    const user = await getSessionUser(p.browser.headers);
    assert.deepEqual({ role: user?.role, onboarding: user?.onboardingCompleted, email: user?.email }, { role: 'investor', onboarding: false, email: p.email });
  });

  it('never lets the client choose role, plan, credits, verification or onboarding', async () => {
    for (const extra of [{ role: 'business_admin' }, { role: 'staff_engineer' }, { planTier: 'pro' }, { creditBalance: 9999 }, { onboardingCompleted: true }, { emailVerified: true }, { twoFactorEnabled: true }, { banned: false, banReason: 'x' }]) {
      const email = uniqueEmail('escalate');
      await new Browser().auth('/sign-up/email', { name: 'E', email, password: PASSWORD, ...extra });
      const row = await db.user.findUnique({ where: { email } });
      if (!row) continue; // refused outright is fine too
      assert.deepEqual([row.role, row.planTier, row.creditBalance, row.onboardingCompleted, row.emailVerified, row.twoFactorEnabled, row.banReason], ['investor', 'Starter Free', 50, false, false, false, null], JSON.stringify(extra));
    }
    assert.equal(await db.user.count({ where: { email: { startsWith: 'escalate-' }, role: { not: 'investor' } } }), 0);
  });

  it('refuses the most used passwords, at sign-up and when one is changed', async () => {
    const email = uniqueEmail('common');
    const { status, body } = await new Browser().auth('/sign-up/email', { name: 'E', email, password: 'password123' });
    assert.deepEqual([status, (body as { code?: string } | null)?.code], [400, 'PASSWORD_COMMON']);
    assert.equal(await db.user.count({ where: { email } }), 0);
    const p = await signUp(), old = await passwordOf(p.id);
    assert.equal((await p.browser.auth('/change-password', { currentPassword: PASSWORD, newPassword: 'qwerty12345' })).status, 400);
    assert.equal(await passwordOf(p.id), old);
  });
  it('refuses the same fields on update-user', async () => {
    const p = await signUp();
    for (const extra of [{ role: 'business_admin' }, { planTier: 'pro' }, { creditBalance: 9999 }, { onboardingCompleted: true }, { twoFactorEnabled: true }, { emailVerified: true }]) await p.browser.auth('/update-user', { name: 'New Name', ...extra });
    const row = await db.user.findUniqueOrThrow({ where: { id: p.id } });
    assert.deepEqual([row.role, row.planTier, row.creditBalance, row.onboardingCompleted, row.twoFactorEnabled, row.emailVerified], ['investor', 'Starter Free', 50, false, false, false]);
  });
});

describe('sign-up limits', () => {
  const attempt = (browser: Browser, email: string) => browser.auth('/sign-up/email', { name: 'E', email, password: PASSWORD });
  it('saves what was ticked, and nothing that was not', async () => {
    const sent = async (consents?: unknown) => {
      const b = new Browser();
      const { body } = await b.auth('/sign-up/email', { name: 'E', email: uniqueEmail(), password: PASSWORD, ...(consents ? { consents } : {}) });
      return (await db.consentRecord.findMany({ where: { userId: (body!.user as { id: string }).id, granted: true }, orderBy: { purpose: 'asc' } })).map((c) => c.purpose);
    };
    assert.deepEqual(await sent({ terms: true, ai: true }), ['ACCOUNT', 'AI_PROCESSING', 'RESEARCH_TERMS']);
    assert.deepEqual(await sent({ terms: true, ai: 'yes' }), ['ACCOUNT', 'RESEARCH_TERMS']);
    assert.deepEqual(await sent({ ai: true }), []);
    assert.deepEqual(await sent(), []);
  });
  it('makes checking which addresses are registered impractical, from one network and for one address', async () => {
    const network = `172.${16 + Math.floor(Math.random() * 16)}.${Math.floor(Math.random() * 250)}`;
    const statuses: number[] = [];
    for (let i = 0; i < SIGNUPS_PER_NETWORK + 2; i += 1) statuses.push((await attempt(Object.assign(new Browser(), { ip: `${network}.${i + 1}` }), uniqueEmail('list'))).status);
    assert.deepEqual([statuses.slice(0, SIGNUPS_PER_NETWORK).every((s) => s === 200), statuses.slice(SIGNUPS_PER_NETWORK)], [true, [429, 429]]);
    const email = uniqueEmail('one');
    const same: number[] = [];
    for (let i = 0; i < SIGNUPS_PER_EMAIL + 1; i += 1) same.push((await attempt(new Browser(), email)).status);
    assert.deepEqual(same, [200, ...Array(SIGNUPS_PER_EMAIL - 1).fill(422), 429]);
  });
  it('refuses a name that is too long instead of cutting it', async () => {
    const r = await new Browser().auth('/sign-up/email', { name: 'x'.repeat(81), email: uniqueEmail(), password: PASSWORD });
    assert.deepEqual([r.status, r.body?.message], [400, 'Names can have up to 80 characters. This one has 81.']);
  });
});

describe('passwords', () => {
  it('are stored as scrypt with N 16384 and r 16, for sign-up and for a changed password', async () => {
    const p = await signUp();
    const isStoredAs = async (password: string) => {
      const [salt, key] = (await passwordOf(p.id)).split(':');
      return scryptSync(password, salt, 64, { N: 16_384, r: 16, p: 1, maxmem: 64 * 1024 * 1024 }).toString('hex') === key;
    };
    assert.ok(await isStoredAs(PASSWORD));
    await p.browser.auth('/change-password', { currentPassword: PASSWORD, newPassword: 'a different password 3' });
    assert.ok(await isStoredAs('a different password 3'));
  });

  it('ends every other session when the password changes, even if the client asks not to', async () => {
    const p = await signUp();
    const other = new Browser();
    await other.auth('/sign-in/email', { email: p.email, password: PASSWORD });
    assert.ok(await getSessionUser(other.headers));
    const changed = await p.browser.auth('/change-password', { currentPassword: PASSWORD, newPassword: 'a different password 2', revokeOtherSessions: false });
    assert.equal(changed.status, 200);
    assert.equal(await getSessionUser(other.headers), null);
    assert.ok(await getSessionUser(p.browser.headers));
  });

  it('keeps the person who changed it signed in, even when an answer to an older request arrives last', async () => {
    const p = await signUp();
    const before = new Map(p.browser.cookies);
    const late = new Browser();
    for (const [k, v] of before) late.cookies.set(k, v);
    await p.browser.auth('/change-password', { currentPassword: PASSWORD, newPassword: 'a different password 4', revokeOtherSessions: true });
    assert.notDeepEqual([...p.browser.cookies], [...before], 'the session is renewed');
    // The same browser asked who it is with the old cookie. That answer must not delete the new cookie.
    const { handleAuth } = await import('@/server/auth/handler');
    const answer = await handleAuth(late.request('/api/auth/get-session'));
    assert.deepEqual([await answer.json(), answer.headers.getSetCookie()], [null, []]);
    assert.ok(await getSessionUser(p.browser.headers));
  });

  it('says nothing was sent when email is off', async () => {
    const p = await signUp();
    for (const path of ['/request-password-reset', '//request-password-reset', '/send-verification-email']) {
      const r = await p.browser.auth(path, { email: p.email });
      assert.equal(r.status, 503, path);
      assert.equal(r.body?.code, 'NOT_CONFIGURED');
    }
    assert.equal(await db.verification.count({ where: { value: p.id } }), 0);
  });
});

describe('two-factor and staff', () => {
  it('gives staff no staff access until two-factor is on, then asks for a code at sign-in', async () => {
    const p = await signUp();
    await db.user.update({ where: { id: p.id }, data: { role: 'business_admin' } });
    const before2fa = await getIdentity(p.browser.headers);
    assert.deepEqual([before2fa?.user.role, before2fa?.assignedRole, before2fa?.needsTwoFactor], ['investor', 'business_admin', true]);
    assert.equal((await call(kpiRoute.GET, p.browser.request('/api/admin/kpis'))).status, 403);
    assert.equal((await call(accountRoute.GET, p.browser.request('/api/account'))).body.needsTwoFactor, true);

    const uri = await enableTwoFactor(p);
    assert.equal((await getSessionUser(p.browser.headers))?.role, 'business_admin');
    assert.equal((await call(kpiRoute.GET, p.browser.request('/api/admin/kpis'))).status, 200);

    const next = new Browser();
    const signIn = await next.auth('/sign-in/email', { email: p.email, password: PASSWORD });
    assert.equal(signIn.body?.twoFactorRedirect, true);
    assert.equal(await getSessionUser(next.headers), null);
    assert.equal((await next.auth('/two-factor/verify-totp', { code: '000000' })).status, 401);
    assert.equal((await next.auth('/two-factor/verify-totp', { code: await totp(uri) })).status, 200);
    assert.equal((await getSessionUser(next.headers))?.role, 'business_admin');

    await next.auth('/two-factor/disable', { password: PASSWORD });
    assert.equal((await getSessionUser(next.headers))?.role, 'investor');
  });

  it('refuses a session made without the second factor', async () => {
    const p = await signUp();
    await enableTwoFactor(p);
    const context = await getAuth().$context;
    await assert.rejects(context.internalAdapter.createSession(p.id), /password and an authenticator code/);
  });

  it('limits code guesses per account across addresses', async () => {
    const p = await signUp();
    await enableTwoFactor(p);
    const statuses: number[] = [];
    for (let i = 0; i < 4; i += 1) {
      const b = new Browser();
      await b.auth('/sign-in/email', { email: p.email, password: PASSWORD });
      for (let j = 0; j < 3; j += 1) statuses.push((await b.auth('/two-factor/verify-totp', { code: '000000' })).status);
    }
    assert.deepEqual(statuses.slice(0, 10).filter((s) => s !== 401), []);
    assert.deepEqual(statuses.slice(10), [429, 429]);
  });

  it('has no working admin plugin endpoints over HTTP', async () => {
    const p = await signUp();
    await db.user.update({ where: { id: p.id }, data: { role: 'business_admin' } });
    await enableTwoFactor(p);
    for (const path of ['/admin/set-role', '//admin/set-role', '/admin/impersonate-user', '/admin/list-users']) assert.equal((await p.browser.auth(path, { userId: p.id, role: 'staff_engineer' })).status, 404, path);
    await assert.rejects(getAuth().api.setRole({ body: { userId: p.id, role: 'investor' }, headers: p.browser.headers }));
  });

  it('locks out a banned account at once', async () => {
    const p = await signUp();
    await db.user.update({ where: { id: p.id }, data: { banned: true } });
    assert.equal(await getSessionUser(p.browser.headers), null);
  });
});

describe('limits and origin', () => {
  it('stores rate limits in the database and refuses bursts', async () => {
    const b = new Browser();
    const statuses: number[] = [];
    for (let i = 0; i < 5; i += 1) statuses.push((await b.auth('/sign-in/email', { email: uniqueEmail(), password: 'nope nope nope' })).status);
    assert.deepEqual(statuses, [401, 401, 401, 429, 429]);
    assert.equal(await db.rateLimit.count({ where: { key: { startsWith: `${b.ip}|` } } }), 1);
  });
  it('says how long the wait really is', async () => {
    const b = new Browser();
    const email = uniqueEmail();
    const attempt = async (from: Browser) => { const { status, body } = await from.auth('/sign-in/email', { email, password: 'nope nope nope' }); return { status, body: body as { code?: string; message?: string } }; };
    for (let i = 0; i < 3; i += 1) await attempt(b);
    const burst = await attempt(b);
    assert.deepEqual([burst.status, burst.body.code], [429, 'RATE_LIMITED']);
    assert.match(burst.body.message!, /wait (?:10|[1-9]) seconds?/);
    // The limit on the account lasts fifteen minutes from the first try. Five have passed.
    for (let i = 0; i < 17; i += 1) await attempt(new Browser());
    await db.$executeRaw`UPDATE better_auth_rate_limits SET last_request = last_request - 300000 WHERE key LIKE 'app:signin:%' AND count >= 20`;
    const locked = await attempt(new Browser());
    assert.match(locked.body.message!, /Too many attempts\. Please wait 10 minutes and try again\./);
  });
  it('refuses an off-site callback', async () => {
    const p = await signUp();
    assert.equal((await new Browser().auth('/sign-in/email', { email: p.email, password: PASSWORD, callbackURL: 'https://evil.example/x' })).status, 403);
  });
});

describe('operator command line', () => {
  const cli = (...args: string[]) => execFileSync(process.execPath, ['scripts/manage-user.mjs', ...args], { env: { ...process.env }, encoding: 'utf8' });
  it('resets a password, ends sessions, resets two-factor, sets a role and writes the audit log', async () => {
    const p = await signUp();
    const temporary = /Temporary password: (\S+)/.exec(cli('reset-password', p.email.toUpperCase()))![1];
    assert.equal(await getSessionUser(p.browser.headers), null);
    assert.equal((await new Browser().auth('/sign-in/email', { email: p.email, password: PASSWORD })).status, 401);
    assert.equal((await p.browser.auth('/sign-in/email', { email: p.email, password: temporary })).status, 200);
    cli('set-role', p.email, 'staff_engineer');
    cli('reset-two-factor', p.email);
    cli('confirm-email', p.email);
    cli('lock', p.email);
    assert.equal((await new Browser().auth('/sign-in/email', { email: p.email, password: temporary })).status, 401);
    const row = await db.user.findUniqueOrThrow({ where: { id: p.id } });
    assert.deepEqual([row.role, row.twoFactorEnabled, row.emailVerified], ['staff_engineer', false, true]);
    assert.equal(await db.auditLog.count({ where: { target: p.id, action: { startsWith: 'cli.' } } }), 5);
    assert.throws(() => cli('set-role', p.email, 'root'));
    const remote = spawnSync(process.execPath, ['scripts/manage-user.mjs', 'lock', p.email], { env: { ...process.env, DATABASE_URL: 'postgresql://u:p@db.invalid/x' }, encoding: 'utf8' });
    assert.equal(remote.status, 1);
    assert.match(remote.stderr, /ALLOW_REMOTE_USER_ADMIN/);
  });
});

describe('proxy', () => {
  it('sends people without a session cookie to sign-in and remembers where they were going', () => {
    const go = (cookie?: string) => proxy(new NextRequest('http://localhost:3000/theses/1?tab=a', { headers: cookie ? { cookie } : {} }));
    assert.equal(go().headers.get('location'), 'http://localhost:3000/login?callbackUrl=%2Ftheses%2F1%3Ftab%3Da');
    assert.equal(go('better-auth.session_token=x').headers.get('location'), null);
  });
  it('gives every page its own content policy and passes the same one to the page itself', () => {
    const open = (path: string) => proxy(new NextRequest(`http://localhost:3000${path}`)).headers;
    const [a, b] = [open('/'), open('/pricing')];
    const nonce = (h: Headers) => /'nonce-([^']+)'/.exec(h.get('content-security-policy') ?? '')?.[1];
    assert.ok(nonce(a) && nonce(a) !== nonce(b));
    assert.equal(a.get('x-middleware-request-content-security-policy'), a.get('content-security-policy'));
    assert.equal(a.get('x-middleware-request-x-nonce'), nonce(a));
  });
});

describe('account endpoints', () => {
  it('records consent and preferences at onboarding, and refuses extra fields', async () => {
    const p = await signUp();
    const input = { market: 'IN', explainLevel: 'PLAIN', acceptTerms: true, aiProcessing: false, emailUpdates: false };
    assert.equal((await call(onboardingRoute.POST, p.browser.request('/x', 'POST', { ...input, role: 'business_admin' }))).status, 400);
    assert.equal((await call(onboardingRoute.POST, p.browser.request('/x', 'POST', { ...input, acceptTerms: false }))).status, 400);
    for (let i = 0; i < 2; i += 1) assert.equal((await call(onboardingRoute.POST, p.browser.request('/x', 'POST', input))).status, 200);
    assert.equal((await getSessionUser(p.browser.headers))?.onboardingCompleted, true);
    assert.equal(await db.consentRecord.count({ where: { userId: p.id } }), 4);
    assert.equal((await call(preferencesRoute.PATCH, p.browser.request('/x', 'PATCH', { theme: 'dark', planTier: 'pro' }))).status, 400);
    const saved = await call(preferencesRoute.PATCH, p.browser.request('/x', 'PATCH', { theme: 'dark' }));
    assert.equal((saved.body.preferences as { theme: string }).theme, 'dark');
  });
});
