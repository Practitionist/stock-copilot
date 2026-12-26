import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { after, before, beforeEach, describe, it } from 'node:test';
import { Browser, closeDb } from './auth.support.ts';
import { makeAccounts, makeBucket, retireAccounts, SAMPLE } from '../../scripts/preview-demo.ts';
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
before(() => { console.log = (...words: unknown[]) => { said.push(words.join(' ')); }; });
after(async () => { console.log = print; await clear(); await closeDb(); });
/** Someone who is really signed in, or a session that "ended" would prove nothing. */
const enter = async (password: string) => { const { b, status } = await signIn(STAFF, password); assert.equal(status, 200); assert.ok(await signedIn(b)); return b; };

describe('the demo accounts of a preview', () => {
  beforeEach(async () => { await clear(); await forgetTries(); await makeAccounts(FIRST); });
  it('are made without a session, and a build that changes nothing signs nobody out', async () => {
    assert.equal(await db.session.count({ where: { user: { email: { in: EMAILS } } } }), 0);
    const b = await enter(FIRST);
    await makeAccounts(FIRST);
    assert.ok(await signedIn(b));
  });
  it('end every session when the password changes', async () => {
    const b = await enter(FIRST);
    await makeAccounts(SECOND);
    assert.equal(await signedIn(b), null);
    assert.notEqual((await signIn(STAFF, FIRST)).status, 200);
    await enter(SECOND);
  });
  for (const change of [{ role: 'investor' }, { emailVerified: false }]) it(`end the sessions of an account that was not a demo one yet: ${Object.keys(change)}`, async () => {
    await db.user.update({ where: { email: STAFF }, data: change });
    const b = await enter(FIRST);
    await makeAccounts(FIRST);
    assert.equal(await signedIn(b), null);
  });
  it('do not keep the session of someone who had the address first', async () => {
    await clear();
    const early = new Browser();
    await early.auth('/sign-up/email', { name: 'Early', email: STAFF, password: 'someone-elses-password-3' });
    assert.ok(await signedIn(early));
    const { id } = await db.user.update({ where: { email: STAFF }, data: { role: 'business_admin', emailVerified: true } });
    await db.conversation.create({ data: { userId: id, title: 'Private chat' } });
    await db.filing.create({ data: { ownerUserId: id, type: 'OTHER', title: 'Private report', source: 'upload', licence: 'USER', status: 'INDEXED' } });
    await makeAccounts(FIRST);
    assert.equal(await signedIn(early), null);
    const now = await db.user.findUniqueOrThrow({ where: { email: STAFF } });
    assert.notEqual(now.id, id);
    assert.deepEqual([await db.conversation.count({ where: { title: 'Private chat' } }), await db.filing.count({ where: { title: 'Private report' } }), now.role], [0, 0, 'business_admin']);
    await enter(FIRST);
  });
  it('keep what they hold when this script made them, also after they were retired', async () => {
    const { id } = await db.user.findUniqueOrThrow({ where: { email: STAFF } });
    await db.conversation.create({ data: { userId: id, title: 'Demo chat' } });
    await makeAccounts(SECOND);
    await retireAccounts();
    await makeAccounts(FIRST);
    assert.equal(await db.conversation.count({ where: { userId: id, title: 'Demo chat' } }), 1);
    await enter(FIRST);
  });
  it('are taken out of use when the password is gone, however often that runs', async () => {
    const b = await enter(FIRST), { id } = await db.user.update({ where: { email: STAFF }, data: { twoFactorEnabled: true } });
    await db.twoFactor.create({ data: { userId: id, secret: 'x', backupCodes: 'x' } });
    for (let run = 0; run < 2; run += 1) {
      await retireAccounts();
      assert.equal(await signedIn(b), null);
      assert.notEqual((await signIn(STAFF, FIRST)).status, 200);
      const users = await db.user.findMany({ where: { email: { in: EMAILS } }, include: { accounts: true, sessions: true } });
      assert.deepEqual(users.map((u) => [u.role, u.twoFactorEnabled, u.accounts.length, u.sessions.length]), EMAILS.map(() => ['investor', false, 0, 0]));
      assert.equal(await db.twoFactor.count({ where: { userId: id } }), 0);
    }
    await clear();
    const everyone = await db.user.count();
    await retireAccounts();
    assert.equal(await db.user.count(), everyone);
  });
  it('can sign in again when their sign-in record was lost', async () => {
    await db.account.deleteMany({ where: { user: { email: STAFF } } });
    assert.notEqual((await signIn(STAFF, FIRST)).status, 200);
    await makeAccounts(FIRST);
    await enter(FIRST);
    assert.equal(await db.account.count({ where: { user: { email: STAFF } } }), 1);
  });
  it('need no second step, so their settings have nothing to warn of', async () => {
    const b = await enter(FIRST);
    const look = async () => { const i = await getIdentity(b.request('/').headers); return [i?.user.role, i?.needsTwoFactor, i?.user.twoFactorEnabled]; };
    assert.deepEqual(await look(), ['investor', true, false]);
    Object.assign(process.env, { PREVIEW_URLS: 'https://app-x.vercel.app', DEMO_PASSWORD: FIRST });
    try { assert.deepEqual(await look(), ['business_admin', false, false]); } finally { delete process.env.PREVIEW_URLS; delete process.env.DEMO_PASSWORD; }
  });
  it('never put the password in the log of the build', () => assert.ok(said.length > 0 && !said.join().includes(FIRST) && !said.join().includes(SECOND)));
});

describe('the demo investor holds a sample', () => {
  const INVESTOR = 'investor@demo.test', idOf = async () => (await db.user.findUniqueOrThrow({ where: { email: INVESTOR } })).id;
  const held = async () => { const userId = await idOf(); return { portfolios: (await db.investorPortfolio.findMany({ where: { userId }, include: { holdings: true } })).map((p) => [p.name, p.holdings.length]), lists: (await db.watchlist.findMany({ where: { userId }, include: { items: true } })).map((w) => [w.name, w.items.length]) }; };
  const FULL = { portfolios: [['Sample portfolio', 5]], lists: [['Banks I watch', 3]] };
  const again = async () => { await forgetTries(); await makeAccounts(FIRST); };
  // Other tests make these companies in their own way, so only what is missing is made, and it goes again.
  let made: string[] = [];
  before(async () => {
    const ids = [...SAMPLE.holdings.map(([id]) => id), ...SAMPLE.watched], there = (await db.instrument.findMany({ where: { id: { in: ids } }, select: { id: true } })).map((i) => i.id);
    made = ids.filter((id) => !there.includes(id));
    await db.instrument.createMany({ data: made.map((id) => ({ id, exchange: 'NSE', symbol: id.slice(4), name: `${id.slice(4)} Limited`, country: 'IN', currency: 'INR', entityType: 'GENERAL' })) });
  });
  after(async () => { await clear(); await db.instrument.deleteMany({ where: { id: { in: made } } }); });
  beforeEach(async () => { await clear(); await again(); });
  it('for the investor alone, and once', async () => {
    await again();
    assert.deepEqual(await held(), FULL);
    assert.equal(await db.investorPortfolio.count({ where: { user: { email: { in: EMAILS } } } }), 1);
    for (const [, quantity, price] of SAMPLE.holdings) assert.ok(quantity % 5 === 0 && price % 100 === 0, 'plainly an example');
  });
  it('also when the account is older than the sample, but never beside holdings of its own', async () => {
    const userId = await idOf();
    const empty = async () => { await db.investorPortfolio.deleteMany({ where: { userId } }); await db.watchlist.deleteMany({ where: { userId } }); await db.auditLog.deleteMany({ where: { action: 'demo.sample', target: userId } }); };
    await empty(); await again();
    assert.deepEqual(await held(), FULL);
    await empty(); await db.investorPortfolio.create({ data: { userId, name: 'Mine' } }); await again();
    assert.deepEqual(await held(), { portfolios: [['Mine', 0]], lists: FULL.lists });
  });
  it('that is the person’s own from then on: a change or a deletion stays', async () => {
    const userId = await idOf();
    await db.holding.deleteMany({ where: { instrumentId: 'NSE:TCS', portfolio: { userId } } });
    await db.watchlist.deleteMany({ where: { userId } });
    await again();
    assert.deepEqual(await held(), { portfolios: [['Sample portfolio', 4]], lists: [] });
    // Retiring takes back only what is still ours.
    await retireAccounts();
    assert.deepEqual(await held(), { portfolios: [['Sample portfolio', 4]], lists: [] });
  });
  it('that goes when they are retired, and comes back with them', async () => {
    await retireAccounts();
    assert.deepEqual(await held(), { portfolios: [], lists: [] });
    await again();
    assert.deepEqual(await held(), FULL);
  });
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
