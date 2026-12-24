import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { WAITING_COOKIE } from '@/features/landing/waiting-question';
import { Welcome } from '@/features/onboarding/welcome';
import { aiStatus } from '@/server/ai/config';
import { getAccount } from '@/server/auth/account';
import { safeCallbackUrl } from '@/server/auth/callback-url';
import { requireUser } from '@/server/auth/session';
import { uploadMode } from '@/server/filings/upload-mode';
import { listConsents } from '@/server/privacy';

export const metadata: Metadata = { title: 'Welcome' };

export default async function WelcomePage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const [user, query, jar] = await Promise.all([requireUser(), searchParams, cookies()]);
  const [account, consents] = await Promise.all([getAccount(user.id), listConsents(user.id)]);
  const granted = (purpose: string) => consents.find((c) => c.purpose === purpose)?.granted ?? false;
  const next = typeof query.next === 'string' ? safeCallbackUrl(query.next, '') || null : null;
  // Someone on the way to another page goes there, and finds the question in the box when they come to ask.
  const question = next === null ? jar.get(WAITING_COOKIE)?.value ?? null : null;
  return (
    <Welcome
      // The agreements cannot be skipped. A reload after them, or a later visit, opens the question.
      step={account.onboarding.completed ? 2 : 1} termsAccepted={granted('ACCOUNT') && granted('RESEARCH_TERMS')} aiConsent={granted('AI_PROCESSING')} emailUpdates={granted('EMAIL_UPDATES')}
      preferences={{ market: account.preferences.market, explainLevel: account.preferences.explainLevel }} next={next} question={question} aiReady={aiStatus().configured} canUpload={uploadMode().available}
    />
  );
}
