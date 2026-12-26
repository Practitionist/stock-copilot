import 'server-only';
import type { SessionUser } from '@/contracts';
import { db } from '@/server/db';
import { recordConsents } from '@/server/privacy/consent';
import type { OnboardingInput, PreferencesInput } from './account-schema';

export interface AccountView {
  user: { id: string; name: string; email: string; role: string; emailVerified: boolean; twoFactorEnabled: boolean; createdAt: string };
  onboarding: { completed: boolean; completedAt: string | null };
  preferences: Required<PreferencesInput>;
  /** 'password' and/or 'google'. Google-only accounts confirm sensitive actions by signing in again. */
  signInMethods: string[];
}
const DEFAULTS = { market: 'IN', explainLevel: 'PLAIN', baseCurrency: 'INR', digest: false, theme: 'system' } as const;

export async function getAccount(userId: string): Promise<AccountView> {
  const row = await db.user.findUniqueOrThrow({ where: { id: userId }, include: { preference: true, accounts: { select: { providerId: true } } } });
  const { market, explainLevel, baseCurrency, digest, theme } = row.preference ?? DEFAULTS;
  return {
    user: { id: row.id, name: row.name, email: row.email, role: row.role, emailVerified: row.emailVerified, twoFactorEnabled: row.twoFactorEnabled, createdAt: row.createdAt.toISOString() },
    onboarding: { completed: row.onboardingCompleted, completedAt: row.onboardedAt?.toISOString() ?? null },
    preferences: { market, explainLevel, baseCurrency, digest, theme } as Required<PreferencesInput>,
    signInMethods: [...new Set(row.accounts.map((a) => (a.providerId === 'credential' ? 'password' : a.providerId)))],
  };
}

export async function updatePreferences(userId: string, input: PreferencesInput): Promise<AccountView> {
  await db.userPreference.upsert({ where: { userId }, update: input, create: { userId, ...input } });
  return getAccount(userId);
}

/** Safe to repeat: preferences are updated, the first completion date is kept, and consent is recorded only when it changes. */
export async function completeOnboarding(user: SessionUser, input: OnboardingInput): Promise<AccountView> {
  const preference = { market: input.market, explainLevel: input.explainLevel, baseCurrency: input.market === 'US' ? 'USD' : 'INR' };
  // Consent and preferences side by side, then "finished" last, so nobody counts as set up without them.
  await Promise.all([
    recordConsents(db, user.id, [{ purpose: 'ACCOUNT', granted: true }, { purpose: 'RESEARCH_TERMS', granted: true }, { purpose: 'AI_PROCESSING', granted: input.aiProcessing }, { purpose: 'EMAIL_UPDATES', granted: input.emailUpdates }]),
    db.userPreference.upsert({ where: { userId: user.id }, update: preference, create: { userId: user.id, ...preference } }),
  ]);
  await db.user.updateMany({ where: { id: user.id, onboardingCompleted: false }, data: { onboardingCompleted: true, onboardedAt: new Date() } });
  return getAccount(user.id);
}
