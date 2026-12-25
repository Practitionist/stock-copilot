/**
 * Runs in a Vercel preview build, after the database is ready (scripts/preview-database.mjs). Safe to repeat.
 *   1. Makes the file bucket named in STORAGE_BUCKET, if it is not there. A bucket made this way is private.
 *   2. With DEMO_PASSWORD set, makes the demo accounts of src/server/auth/demo.ts, or gives them that password again.
 */
import { hashPassword } from 'better-auth/crypto';
import { storageVars } from '@/lib/storage-settings';
import { adjustAllowance } from '@/server/admin/customers';
import { getAuth } from '@/server/auth/auth';
import { DEMO_ACCOUNTS } from '@/server/auth/demo';
import { db } from '@/server/db';
import { signedHeaders } from '@/server/filings/s3-sign';

async function makeBucket() {
  const s = storageVars(process.env);
  if (!s.STORAGE_ENDPOINT || !s.STORAGE_BUCKET || !s.STORAGE_REGION || !s.STORAGE_ACCESS_KEY_ID || !s.STORAGE_SECRET_ACCESS_KEY) return console.log('File storage: not set up.');
  const keys = { region: s.STORAGE_REGION, accessKeyId: s.STORAGE_ACCESS_KEY_ID, secretAccessKey: s.STORAGE_SECRET_ACCESS_KEY };
  const send = (method: string) => { const url = new URL(`${s.STORAGE_ENDPOINT!.replace(/\/$/, '')}/${s.STORAGE_BUCKET}`); return fetch(url, { method, headers: signedHeaders(keys, method, url), signal: AbortSignal.timeout(20_000) }); };
  const there = await send('HEAD');
  if (there.ok) return console.log('File storage: the bucket is there.');
  if (there.status !== 404) throw new Error(`File storage did not accept our key (status ${there.status}).`);
  const made = await send('PUT');
  // Two builds at once may both try.
  if (!made.ok && made.status !== 409) throw new Error(`The file bucket could not be made (status ${made.status}).`);
  console.log('File storage: made a private bucket.');
}

async function makeAccounts(password: string) {
  for (const { email, name, role } of DEMO_ACCOUNTS) {
    let user = await db.user.findUnique({ where: { email }, select: { id: true } });
    if (!user) {
      await getAuth().api.signUpEmail({ body: { email, name, password, consents: { terms: true, ai: true } } as { email: string; name: string; password: string } });
      user = await db.user.findUniqueOrThrow({ where: { email }, select: { id: true } });
    }
    await db.user.update({ where: { id: user.id }, data: { role, onboardingCompleted: true, onboardedAt: new Date(), emailVerified: true } });
    await db.account.updateMany({ where: { userId: user.id, providerId: 'credential' }, data: { password: await hashPassword(password) } });
    for (const [unit, delta] of [['QUICK', 300], ['DEEP', 10]] as const) await adjustAllowance(user.id, user.id, { unit, delta, reason: 'Demo account on a test site', idempotencyKey: `demo-${unit}-${user.id}` });
  }
  console.log(`Demo accounts: ${DEMO_ACCOUNTS.length} ready.`);
}

async function main() {
  if (process.env.VERCEL !== '1' || process.env.VERCEL_ENV !== 'preview') throw new Error('This script only runs in a Vercel preview build.');
  await makeBucket();
  const password = process.env.DEMO_PASSWORD?.trim();
  if (password) await makeAccounts(password); else console.log('Demo accounts: DEMO_PASSWORD is not set.');
}
main().then(() => db.$disconnect()).catch(async (e) => { console.error(`Preview extras failed: ${e instanceof Error ? e.message : 'unknown'}`); await db.$disconnect(); process.exitCode = 1; });
