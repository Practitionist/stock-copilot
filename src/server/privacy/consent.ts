import 'server-only';
import { NOTICE_VERSION, consentPurposes, type ConsentPurpose, type PrivacyOverview } from '@/contracts';
import { Prisma } from '@/generated/prisma/client';
import { db, type Tx } from '@/server/db';
import { AppError } from '@/server/lib/errors';

/** The account cannot run without these. Withdrawing them means deleting the account. */
const REQUIRED: readonly ConsentPurpose[] = ['ACCOUNT', 'RESEARCH_TERMS'];
export interface ConsentChange { purpose: ConsentPurpose; granted: boolean }

/** Consent is opt-in: no record means no consent. */
export async function hasConsent(userId: string, purpose: ConsentPurpose): Promise<boolean> {
  const latest = await db.consentRecord.findFirst({ where: { userId, purpose }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { granted: true } });
  return latest?.granted === true;
}

/** Call before doing anything that depends on the purpose, such as sending a question to an AI model. */
export async function assertConsent(userId: string, purpose: ConsentPurpose): Promise<void> {
  if (await hasConsent(userId, purpose)) return;
  throw new AppError('FORBIDDEN', purpose === 'AI_PROCESSING' ? 'AI answers are turned off for your account. You can turn them on in Settings, under Privacy.' : 'You have not agreed to this use of your data. You can change that in Settings, under Privacy.', { reason: 'CONSENT_REQUIRED', purpose });
}

/** Adds rows only where the answer or the notice changed, so the history stays readable. One statement for all of them. */
export async function recordConsents(tx: Tx | typeof db, userId: string, changes: readonly ConsentChange[]): Promise<void> {
  if (changes.length === 0) return;
  const wanted = Prisma.join(changes.map((c) => Prisma.sql`(${c.purpose}::text, ${c.granted}::boolean)`));
  await tx.$executeRaw`
    INSERT INTO consent_records (id, user_id, purpose, granted, notice_version)
    SELECT gen_random_uuid()::text, ${userId}, w.purpose, w.granted, ${NOTICE_VERSION} FROM (VALUES ${wanted}) AS w (purpose, granted)
    LEFT JOIN LATERAL (SELECT granted, notice_version FROM consent_records c WHERE c.user_id = ${userId} AND c.purpose = w.purpose ORDER BY created_at DESC, id DESC LIMIT 1) AS latest ON true
    WHERE latest.granted IS DISTINCT FROM w.granted OR latest.notice_version IS DISTINCT FROM ${NOTICE_VERSION}`;
}

export async function setConsents(userId: string, changes: readonly ConsentChange[]): Promise<PrivacyOverview['consents']> {
  if (changes.some((c) => !c.granted && REQUIRED.includes(c.purpose))) throw new AppError('CONFLICT', 'Your account needs this to work. To withdraw it, delete your account.');
  await recordConsents(db, userId, changes);
  return listConsents(userId);
}

export async function listConsents(userId: string): Promise<PrivacyOverview['consents']> {
  const rows = await db.$queryRaw<{ purpose: string; granted: boolean; at: Date }[]>`
    SELECT DISTINCT ON (purpose) purpose, granted, created_at AS at FROM consent_records WHERE user_id = ${userId} ORDER BY purpose, created_at DESC, id DESC`;
  return consentPurposes.map((purpose) => {
    const row = rows.find((r) => r.purpose === purpose);
    return { purpose, granted: row?.granted ?? false, at: row?.at.toISOString() ?? null, required: REQUIRED.includes(purpose) };
  });
}
