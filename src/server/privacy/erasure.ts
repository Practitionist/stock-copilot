import 'server-only';
import { verifyPassword } from 'better-auth/crypto';
import type { Identity } from '@/server/auth/session';
import { cancelEverythingNow } from '@/server/billing/checkout';
import { db } from '@/server/db';
import { uploadMode } from '@/server/filings/upload-mode';
import { AppError } from '@/server/lib/errors';
import { log } from '@/server/lib/log';
import { policy } from '@/server/policy';
import { USER_TABLES, countTables, unlinkedDeletes, type Subject, type UserTable } from './inventory';
import { RETENTION, purgeBefore, yearsFor, type RetentionRule } from './retention';
import { dueDate } from './requests';

const FRESH_SIGN_IN_MS = 10 * 60_000;
export interface KeptRecord { rule: RetentionRule['id']; label: string; count: number; keeps: string; until: string; basis: string }
export interface ErasureReport { requestId: string; completedAt: string; deleted: { table: string; count: number }[]; kept: KeptRecord[]; subscriptionsStopped: number; }

/** Password if the account has one. Google-only accounts must have signed in within the last ten minutes. */
async function assertItIsThem(identity: Identity, hash: string | null | undefined, password: string | undefined) {
  if (hash) {
    if (!password || !(await verifyPassword({ hash, password }))) throw new AppError('FORBIDDEN', 'That password is not right. Nothing was deleted.', { reason: 'PASSWORD_REQUIRED' });
  } else if (Date.now() - identity.sessionCreatedAt.getTime() > FRESH_SIGN_IN_MS) {
    throw new AppError('FORBIDDEN', 'Please sign out, sign in again and then delete your account within ten minutes. Nothing was deleted.', { reason: 'SIGN_IN_AGAIN' });
  }
}

/** Marks an account that is on its way out. Sign-in refuses it, and so does every session it still has. */
export const BEING_DELETED = 'ACCOUNT_BEING_DELETED';
/** Longer than a request can run. If the server stops half way, the person can get in again and retry. */
const BLOCK_MS = 5 * 60_000;
const blockSignIns = (userId: string) => db.user.updateMany({ where: { id: userId }, data: { banned: true, banReason: BEING_DELETED, banExpires: new Date(Date.now() + BLOCK_MS) } });
const allowSignIns = (userId: string) => db.user.updateMany({ where: { id: userId, banReason: BEING_DELETED }, data: { banned: false, banReason: null, banExpires: null } });

export async function eraseAccount(identity: Identity, password: string | undefined): Promise<ErasureReport> {
  const userId = identity.user.id;
  const person = await db.user.findUnique({ where: { id: userId }, select: { accounts: { where: { providerId: 'credential', password: { not: null } }, select: { password: true } } } });
  if (!person) throw new AppError('NOT_FOUND', 'This account no longer exists.');
  await assertItIsThem(identity, person.accounts[0]?.password, password);
  return eraseUnasked(identity.user);
}

/** The same without asking who it is. Only for our own scripts: whoever calls this must have a reason of their own. */
export async function eraseUnasked({ id: userId, email }: { id: string; email: string }): Promise<ErasureReport> {
  // From here on nobody can sign in, on this device or another, unless something fails and we say so.
  try {
    const [, request] = await Promise.all([blockSignIns(userId), db.privacyRequest.create({ data: { userId, type: 'ERASURE', status: 'IN_PROGRESS', dueAt: dueDate() } })]);
    return await erase({ id: userId }, email, request.id);
  } catch (error) {
    await allowSignIns(userId).catch(() => log.error('privacy.erasure_block_not_lifted'));
    throw error;
  }
}

async function erase(subject: Subject, email: string, requestId: string): Promise<ErasureReport> {
  // Outside systems first. If one fails we stop, and the person still has an account to try again from.
  const [counts, subscriptionsStopped] = await Promise.all([countTables(db, subject), cancelEverythingNow(subject.id)]);
  await eraseDocuments(subject.id, counts);

  const deleted: ErasureReport['deleted'] = [];
  const kept = new Map<RetentionRule['id'], number>();
  for (const [name, table] of Object.entries(USER_TABLES) as [UserTable, (typeof USER_TABLES)[UserTable]][]) {
    const count = counts.get(name) ?? 0;
    if (count === 0) continue;
    if (table.onErase === 'delete') deleted.push({ table: name, count });
    else if (name !== 'AiRunStep') kept.set(table.onErase, (kept.get(table.onErase) ?? 0) + count);
  }
  const now = new Date();
  const report: ErasureReport = {
    requestId, completedAt: now.toISOString(), deleted, subscriptionsStopped,
    kept: [...kept].map(([id, count]) => {
      const rule = RETENTION[id];
      const until = new Date(now);
      until.setUTCFullYear(until.getUTCFullYear() + yearsFor(rule, policy().registered));
      return { rule: id, label: rule.label, count, keeps: rule.keeps, until: until.toISOString(), basis: rule.basis };
    }),
  };
  if ((await deleteEverything(subject, email, report)) === 0) throw new AppError('NOT_FOUND', 'This account no longer exists.');
  log.info('privacy.account_erased', { requestId: report.requestId });
  return report;
}

/** Files live outside the database, so they go before the account does. */
async function eraseDocuments(userId: string, counts: Map<UserTable, number>): Promise<void> {
  // Figures read from an upload would otherwise lose their link to it and stay behind.
  if (counts.get('StatementPeriod')) await db.statementPeriod.deleteMany({ where: { filing: { ownerUserId: userId } } });
  // Nothing was finished or is waiting in storage. Unfinished files only exist when the browser sends them there itself.
  if (!counts.get('Filing') && uploadMode().mode !== 'storage') return;
  const { deleteAllUploads } = await import('@/server/filings');
  try { await deleteAllUploads(userId); } catch {
    throw new AppError('UNAVAILABLE', 'We could not delete your uploaded files just now, so we stopped. Your account is still here. Please try again.');
  }
}

/**
 * Removes the person and everything they wrote from records the law makes us keep, deletes what does not go with the
 * user row, closes the request, and deletes the user row, which takes everything else with it. One statement, so it all
 * happens or none of it does, in a single trip. It waits for any payment being handled, which locks the same user row.
 * Payments and consent history lose their link to the person when the row goes (ON DELETE SET NULL).
 */
async function deleteEverything(subject: Subject, email: string, report: ErasureReport): Promise<number> {
  const { id } = subject;
  return db.$executeRaw`
    WITH ${unlinkedDeletes(subject, email)},
    steps AS (UPDATE ai_run_steps SET input = NULL, output = NULL, error = NULL WHERE run_id IN (SELECT id FROM ai_runs WHERE user_id = ${id})),
    runs AS (UPDATE ai_runs SET user_id = NULL, input = '{}', evidence = '{}', output = NULL, validation = NULL, error = NULL, conversation_id = NULL, instrument_id = NULL, idempotency_key = NULL, request_id = NULL,
      finished_at = CASE WHEN status IN ('QUEUED', 'RUNNING', 'VALIDATING') THEN now() ELSE finished_at END,
      status = CASE WHEN status IN ('QUEUED', 'RUNNING', 'VALIDATING') THEN 'CANCELLED' ELSE status END WHERE user_id = ${id}),
    staff AS (UPDATE audit_logs SET reason = NULL, meta = '{}' WHERE target = ${id}),
    requests AS (UPDATE privacy_requests SET user_id = NULL, details = NULL,
      status = CASE WHEN id = ${report.requestId} THEN 'COMPLETED' ELSE status END,
      completed_at = CASE WHEN id = ${report.requestId} THEN ${new Date(report.completedAt)} ELSE completed_at END,
      outcome = CASE WHEN id = ${report.requestId} THEN ${JSON.stringify(report)}::jsonb ELSE outcome END
      WHERE user_id = ${id})
    DELETE FROM better_auth_users WHERE id = ${id}`;
}

/**
 * Nightly: deletes kept records once their time is up. Only records already separated from a person, plus old staff logs.
 * Also deletes files that were sent to storage and never turned into a document within a day.
 */
export async function purgeExpiredRecords(now = new Date()) {
  const { registered } = policy();
  const before = (id: RetentionRule['id']) => ({ lt: purgeBefore(RETENTION[id], registered, now) });
  // One that fails must not keep the others from their work, tonight or any night. The job still counts as failed.
  const failures: unknown[] = [];
  const part = async (name: string, work: () => Promise<number>) => {
    try { return await work(); } catch (error) { failures.push(error); log.error('privacy.purge_part_failed', { part: name, error: error instanceof Error ? error.name : 'unknown' }); return 0; }
  };
  const result = {
    runs: await part('runs', async () => (await db.aiRun.deleteMany({ where: { userId: null, createdAt: before('PROCESSING_LOG') } })).count),
    consents: await part('consents', async () => (await db.consentRecord.deleteMany({ where: { userId: null, createdAt: before('CONSENT_PROOF') } })).count),
    requests: await part('requests', async () => (await db.privacyRequest.deleteMany({ where: { userId: null, createdAt: before('PRIVACY_REQUEST') } })).count),
    payments: await part('payments', async () => (await db.payment.deleteMany({ where: { userId: null, createdAt: before('FINANCIAL') } })).count),
    audit: await part('audit', async () => (await db.auditLog.deleteMany({ where: { createdAt: before('STAFF_AUDIT') } })).count),
    uploads: await part('uploads', async () => (await import('@/server/filings')).purgeAbandonedUploads(now)),
    // Answers whose document was deleted when only its quotes were taken out. Last, because it reads the most.
    leftovers: await part('leftovers', async () => (await import('./deleted-source')).removeLeftovers()),
  };
  if (failures.length) throw failures[0];
  return result;
}
