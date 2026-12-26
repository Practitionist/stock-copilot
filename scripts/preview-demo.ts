/**
 * Runs in a Vercel preview build, after the database is ready (scripts/preview-database.mjs). Safe to repeat.
 *   1. Makes the file bucket named in STORAGE_BUCKET, if it is not there. A bucket made this way is private.
 *   2. With DEMO_PASSWORD set, makes the demo accounts of src/server/auth/demo.ts, or gives them that password again.
 *      Without it, takes them out of use.
 */
import { randomUUID } from 'node:crypto';
import { hashPassword, verifyPassword } from 'better-auth/crypto';
import { storageVars } from '@/lib/storage-settings';
import { adjustAllowance } from '@/server/admin/customers';
import { getAuth } from '@/server/auth/auth';
import { DEMO_ACCOUNTS } from '@/server/auth/demo';
import { inTransaction, lockUser } from '@/server/billing/lock';
import { db } from '@/server/db';
import { eraseUnasked } from '@/server/privacy';
import { signedHeaders } from '@/server/filings/s3-sign';
import { removeLeftovers } from '@/server/privacy/deleted-source';

/** Amazon makes a bucket in its oldest region unless told otherwise, and refuses to be told that one. Other stores have no regions to name. */
const placeOf = (endpoint: string, region: string) => (/\.amazonaws\.com(?:\.cn)?$/.test(new URL(endpoint).hostname) && region !== 'us-east-1' ? `<CreateBucketConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><LocationConstraint>${region}</LocationConstraint></CreateBucketConfiguration>` : '');

export async function makeBucket(vars: object = process.env) {
  const s = storageVars(vars);
  if (!s.STORAGE_ENDPOINT || !s.STORAGE_BUCKET || !s.STORAGE_REGION || !s.STORAGE_ACCESS_KEY_ID || !s.STORAGE_SECRET_ACCESS_KEY) return console.log('File storage: not set up.');
  const keys = { region: s.STORAGE_REGION, accessKeyId: s.STORAGE_ACCESS_KEY_ID, secretAccessKey: s.STORAGE_SECRET_ACCESS_KEY };
  const send = (method: string, body = '') => { const url = new URL(`${s.STORAGE_ENDPOINT!.replace(/\/$/, '')}/${s.STORAGE_BUCKET}`); return fetch(url, { method, headers: signedHeaders(keys, method, url, {}, body), signal: AbortSignal.timeout(20_000), ...(body ? { body } : {}) }); };
  const there = await send('HEAD');
  if (there.ok) return console.log('File storage: the bucket is there.');
  if (there.status !== 404) throw new Error(`File storage did not accept our key (status ${there.status}).`);
  const made = await send('PUT', placeOf(s.STORAGE_ENDPOINT, s.STORAGE_REGION));
  // Two builds at once may both try.
  if (!made.ok && made.status !== 409) throw new Error(`The file bucket could not be made (status ${made.status}).`);
  console.log('File storage: made a private bucket.');
}

/** The answers this script gives each account it makes. Nobody else can write a key like this, so it also says who made the account. */
const EXTRAS = [['QUICK', 300], ['DEEP', 10]] as const, extraKey = (unit: string, userId: string) => `demo-${unit}-${userId}`;
const isOurs = async (userId: string) => (await db.creditGrant.count({ where: { userId, idempotencyKey: { in: EXTRAS.map(([unit]) => `admin:${extraKey(unit, userId)}`) } } })) > 0;

/**
 * What the demo investor owns and watches. Made up: round numbers of shares at round prices that nobody paid, under a name
 * that says so. The companies are real, and so are their figures.
 */
export const SAMPLE = {
  portfolio: 'Sample portfolio', holdings: [['NSE:HDFCBANK', 10, 1000], ['NSE:INFY', 20, 1500], ['NSE:WIPRO', 50, 200], ['NSE:DRREDDY', 10, 1000], ['NSE:TCS', 5, 3000]],
  watchlist: 'Banks I watch', watched: ['NSE:ICICIBANK', 'NSE:AXISBANK', 'NSE:KOTAKBANK'],
} as const;
const GIVEN = 'demo.sample';
/** Given once. After that it is the person's own: what they changed or deleted is not put back by the next build. */
async function giveSample(userId: string) {
  const ids = [...SAMPLE.holdings.map(([id]) => id), ...SAMPLE.watched];
  // Without the companies, on a database that was not filled, there is nothing to hold yet. The next build tries again.
  if ((await db.instrument.count({ where: { id: { in: ids } } })) < ids.length) return console.log('Demo sample: the companies are not loaded yet.');
  await inTransaction(async (tx) => {
    // Two builds at once: the second waits here and then sees that it was given.
    await lockUser(tx, userId);
    if (await tx.auditLog.count({ where: { action: GIVEN, target: userId } })) return;
    if (!(await tx.investorPortfolio.count({ where: { userId } }))) await tx.investorPortfolio.create({ data: { userId, name: SAMPLE.portfolio, holdings: { create: SAMPLE.holdings.map(([instrumentId, quantity, avgCost]) => ({ instrumentId, quantity, avgCost })) } } });
    if (!(await tx.watchlist.count({ where: { userId } }))) await tx.watchlist.create({ data: { userId, name: SAMPLE.watchlist, items: { create: SAMPLE.watched.map((instrumentId) => ({ instrumentId })) } } });
    await tx.auditLog.create({ data: { action: GIVEN, target: userId, reason: 'Made-up holdings for the demo investor of a test site' } });
  });
}
/** Taken back when the accounts are retired, unless the person made it their own. */
async function takeSampleBack(userIds: string[]) {
  const same = (a: readonly string[], b: readonly string[]) => [...a].sort().join() === [...b].sort().join(), userId = { in: userIds };
  const [portfolios, lists] = await Promise.all([db.investorPortfolio.findMany({ where: { userId, name: SAMPLE.portfolio }, include: { holdings: true } }), db.watchlist.findMany({ where: { userId, name: SAMPLE.watchlist }, include: { items: true } })]);
  const mine = portfolios.filter((p) => same(p.holdings.map((h) => `${h.instrumentId} ${h.quantity.toNumber()} ${h.avgCost.toNumber()}`), SAMPLE.holdings.map((h) => h.join(' ')))), watched = lists.filter((w) => same(w.items.map((i) => i.instrumentId), SAMPLE.watched));
  await db.$transaction([
    db.investorPortfolio.deleteMany({ where: { id: { in: mine.map((p) => p.id) } } }), db.watchlist.deleteMany({ where: { id: { in: watched.map((w) => w.id) } } }),
    db.auditLog.deleteMany({ where: { action: GIVEN, target: { in: userIds } } }),
  ]);
}

/**
 * An account that someone else opened with one of these addresses is deleted with all it holds, and a new one is made.
 * Whoever holds the address before we make it a demo account, or knows an older password, must not stay signed in. When
 * nothing changed the sessions are left alone, so a new build does not sign out the people who are looking around.
 */
export async function makeAccounts(password: string) {
  for (const { email, name, role } of DEMO_ACCOUNTS) {
    const find = () => db.user.findUnique({ where: { email }, select: { id: true, role: true, emailVerified: true, accounts: { where: { providerId: 'credential' }, select: { id: true, password: true } } } });
    let before = await find();
    if (before && !(await isOurs(before.id))) { await eraseUnasked({ id: before.id, email }); before = null; }
    if (!before) await getAuth().api.signUpEmail({ body: { email, name, password, consents: { terms: true, ai: true } } as { email: string; name: string; password: string } });
    const user = before ?? await find();
    if (!user) throw new Error('A demo account could not be made.');
    const [credential] = user.accounts, known = Boolean(credential?.password) && await verifyPassword({ hash: credential.password!, password });
    const unchanged = before !== null && known && before.role === role && before.emailVerified;
    const hash = known ? null : await hashPassword(password);
    await db.$transaction([
      db.user.update({ where: { id: user.id }, data: { role, onboardingCompleted: true, onboardedAt: new Date(), emailVerified: true } }),
      // Making the user and its sign-in are two steps, so a build that broke between them left a user nobody can sign in as.
      ...(hash ? [credential ? db.account.update({ where: { id: credential.id }, data: { password: hash } }) : db.account.create({ data: { id: randomUUID(), accountId: user.id, providerId: 'credential', userId: user.id, password: hash } })] : []),
      ...(unchanged ? [] : [db.session.deleteMany({ where: { userId: user.id } })]),
    ]);
    if (role === 'investor') await giveSample(user.id);
    for (const [unit, delta] of EXTRAS) await adjustAllowance(user.id, user.id, { unit, delta, reason: 'Demo account on a test site', idempotencyKey: extraKey(unit, user.id) });
  }
  console.log(`Demo accounts: ${DEMO_ACCOUNTS.length} ready.`);
}

/** Nobody can sign in to them any more, and they are staff no more. The sample goes; what people added stays, for when the demo is switched on again. */
export async function retireAccounts() {
  const found = await db.user.findMany({ where: { email: { in: DEMO_ACCOUNTS.map((a) => a.email) } }, select: { id: true } }), userId = { in: found.map((u) => u.id) };
  if (found.length) await db.$transaction([
    db.account.deleteMany({ where: { userId } }), db.twoFactor.deleteMany({ where: { userId } }),
    db.user.updateMany({ where: { id: userId }, data: { role: 'investor', twoFactorEnabled: false } }),
    db.session.deleteMany({ where: { userId } }),
  ]);
  if (found.length) await takeSampleBack(found.map((u) => u.id));
  console.log(`Demo accounts: DEMO_PASSWORD is not set. ${found.length ? `${found.length} taken out of use.` : 'There are none.'}`);
}

async function main() {
  if (process.env.VERCEL !== '1' || process.env.VERCEL_ENV !== 'preview') throw new Error('This script only runs in a Vercel preview build.');
  await makeBucket();
  // A test site has no nightly job, so what an older version left of deleted documents goes here.
  console.log(`Deleted documents: ${await removeLeftovers()} saved records cleaned.`);
  const password = process.env.DEMO_PASSWORD?.trim();
  await (password ? makeAccounts(password) : retireAccounts());
}
if (process.argv[1]?.endsWith('preview-demo.ts')) main().then(() => db.$disconnect()).catch(async (e) => { console.error(`Preview extras failed: ${e instanceof Error ? e.message : 'unknown'}`); await db.$disconnect(); process.exitCode = 1; });
