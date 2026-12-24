import type { Metadata } from 'next';
import { carriedQuestion } from '@/features/landing/questions';
import { Welcome } from '@/features/onboarding/welcome';
import { aiStatus } from '@/server/ai/config';
import { getAccount } from '@/server/auth/account';
import { safeCallbackUrl } from '@/server/auth/callback-url';
import { requireUser } from '@/server/auth/session';
import { uploadMode } from '@/server/filings/upload-mode';
import { listConsents } from '@/server/privacy';

export const metadata: Metadata = { title: 'Welcome' };

export default async function WelcomePage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const [user, query] = await Promise.all([requireUser(), searchParams]);
  const [account, consents] = await Promise.all([getAccount(user.id), listConsents(user.id)]);
  const granted = (purpose: string) => consents.find((c) => c.purpose === purpose)?.granted ?? false;
  const next = typeof query.next === 'string' ? safeCallbackUrl(query.next, '') || null : null;
  return (
    <Welcome
      // The agreements cannot be skipped. A reload after them, or a later visit, opens the question.
      step={account.onboarding.completed ? 2 : 1} termsAccepted={granted('ACCOUNT') && granted('RESEARCH_TERMS')} aiConsent={granted('AI_PROCESSING')} emailUpdates={granted('EMAIL_UPDATES')}
      preferences={{ market: account.preferences.market, explainLevel: account.preferences.explainLevel }} next={next} question={carriedQuestion(next)} aiReady={aiStatus().configured} canUpload={uploadMode().available}
    />
  );
}
