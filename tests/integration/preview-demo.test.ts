import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { Browser, closeDb } from './auth.support.ts';
import { makeAccounts, makeBucket } from '../../scripts/preview-demo.ts';
import { DEMO_ACCOUNTS } from '@/server/auth/demo';
import { getIdentity } from '@/server/auth/session';
import { db } from '@/server/db';

const [FIRST, SECOND] = ['a-first-demo-password-1', 'a-second-demo-password-2'], EMAILS = DEMO_ACCOUNTS.map((a) => a.email), STAFF = 'business@demo.test';
const clear = () => db.user.deleteMany({ where: { email: { in: EMAILS } } });
/** These addresses are fixed, so tries of an earlier run within the hour would count against this one. */
const forgetTries = () => db.rateLimit.deleteMany({ where: { OR: [{ key: { startsWith: 'app:signup-net:' } }, { key: { in: EMAILS.flatMap((e) => { const k = createHash('sha256').update(e).digest('hex').slice(0, 32); return [`app:signup:${k}`, `app:signin:${k}`]; }) } }] } });
const signIn = async (email: string, password: string) => { const b = new Browser(); return { b, status: (await b.auth('/sign-in/email', { email, password })).status }; };
const signedIn = async (b: Browser) => (await getIdentity(b.request('/').headers))?.user.role ?? null;
const said: string[] = [], print = console.log;
before(async () => { await clear(); await forgetTries(); console.log = (...words: unknown[]) => { said.push(words.join(' ')); }; });
after(async () => { console.log = print; await clear(); await closeDb(); });

describe('the demo accounts of a preview', () => {
  it('are made once, and a build that changes nothing signs nobody out', async () => {
    await makeAccounts(FIRST);
    assert.equal(await db.session.count({ where: { user: { email: { in: EMAILS } } } }), 0, 'making them leaves no session behind');
    const { b, status } = await signIn(STAFF, FIRST);
    assert.equal(status, 200);
    await makeAccounts(FIRST);
    assert.ok(await signedIn(b));
  });
  it('end every session when the password changes', async () => {
    const { b } = await signIn(STAFF, FIRST);
    await makeAccounts(SECOND);
    assert.equal(await signedIn(b), null);
    assert.notEqual((await signIn(STAFF, FIRST)).status, 200);
    assert.equal((await signIn(STAFF, SECOND)).status, 200);
  });
  it('do not keep the session of someone who had the address first, also when they knew the password', async () => {
    for (const change of [{ role: 'investor' }, { emailVerified: false }]) {
      await db.user.update({ where: { email: STAFF }, data: change });
      const { b, status } = await signIn(STAFF, SECOND);
      assert.equal(status, 200);
      await makeAccounts(SECOND);
      assert.equal(await signedIn(b), null, JSON.stringify(change));
    }
    await clear();
    const early = new Browser();
    await early.auth('/sign-up/email', { name: 'Early', email: STAFF, password: 'someone-elses-password-3' });
    assert.ok(await signedIn(early));
    await makeAccounts(SECOND);
    assert.equal(await signedIn(early), null);
  });
  it('can sign in again when their sign-in record was lost', async () => {
    await db.account.deleteMany({ where: { user: { email: STAFF } } });
    await makeAccounts(SECOND);
    assert.equal((await signIn(STAFF, SECOND)).status, 200);
    assert.equal(await db.account.count({ where: { user: { email: STAFF } } }), 1);
  });
  it('need no second step, so their settings have nothing to warn of', async () => {
    const { b } = await signIn(STAFF, SECOND);
    const look = async () => { const i = await getIdentity(b.request('/').headers); return [i?.user.role, i?.needsTwoFactor, i?.user.twoFactorEnabled]; };
    assert.deepEqual(await look(), ['investor', true, false]);
    Object.assign(process.env, { PREVIEW_URLS: 'https://app-x.vercel.app', DEMO_PASSWORD: SECOND });
    try { assert.deepEqual(await look(), ['business_admin', false, false]); } finally { delete process.env.PREVIEW_URLS; delete process.env.DEMO_PASSWORD; }
  });
  it('never put the password in the log of the build', () => assert.ok(said.length > 0 && !said.join().includes(FIRST) && !said.join().includes(SECOND)));
});

describe('the file bucket of a preview', () => {
  const made = async (endpoint: string, region: string) => {
    const real = globalThis.fetch, sent: { method: string; body: string }[] = [];
    globalThis.fetch = (async (_: unknown, init: RequestInit) => { sent.push({ method: init.method!, body: String(init.body ?? '') }); return new Response(null, { status: init.method === 'HEAD' ? 404 : 200 }); }) as typeof fetch;
    try { await makeBucket({ STORAGE_ENDPOINT: endpoint, STORAGE_REGION: region, STORAGE_BUCKET: 'reports', STORAGE_ACCESS_KEY_ID: 'id', STORAGE_SECRET_ACCESS_KEY: 'key' }); } finally { globalThis.fetch = real; }
    return sent;
  };
  it('is told its region at Amazon only, and not the one Amazon refuses to be told', async () => {
    const [head, put] = await made('https://s3.eu-west-1.amazonaws.com', 'eu-west-1');
    assert.deepEqual([head.method, put.method], ['HEAD', 'PUT']);
    assert.match(put.body, /<LocationConstraint>eu-west-1<\/LocationConstraint>/);
    for (const [endpoint, region] of [['https://s3.amazonaws.com', 'us-east-1'], ['https://store.example.test', 'aws-us-east-1'], ['https://other.example.test', 'auto'], ['https://amazonaws.com.example.test', 'eu-west-1']]) assert.equal((await made(endpoint, region))[1].body, '', endpoint);
  });
});
