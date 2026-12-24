import type { Metadata } from 'next';
import { instrumentsById } from '@/features/copilot/queries';
import { Welcome } from '@/features/onboarding/welcome';
import { isWatching, starterCompanies } from '@/features/company/queries';
import { getAccount } from '@/server/auth/account';
import { safeCallbackUrl } from '@/server/auth/callback-url';
import { requireUser } from '@/server/auth/session';
import { uploadMode } from '@/server/filings/upload-mode';
import { listConsents } from '@/server/privacy';

export const metadata: Metadata = { title: 'Welcome' };

export default async function WelcomePage({ searchParams }: { searchParams: Promise<{ step?: string; next?: string; company?: string }> }) {
  const [user, query] = await Promise.all([requireUser(), searchParams]);
  const [account, consents, IN, US, [picked], watching] = await Promise.all([getAccount(user.id), listConsents(user.id), starterCompanies('IN'), starterCompanies('US'), instrumentsById(typeof query.company === 'string' ? [query.company] : []), typeof query.company === 'string' ? isWatching(user.id, query.company) : false]);
  const granted = (purpose: string) => consents.find((c) => c.purpose === purpose)?.granted ?? false;
  const termsAccepted = granted('ACCOUNT') && granted('RESEARCH_TERMS');
  const completed = account.onboarding.completed;
  // The address can ask for a step, but consent cannot be skipped and finished people only need the last one.
  const step = completed ? 3 : query.step === '2' && termsAccepted ? 2 : 1;
  const next = query.next ? safeCallbackUrl(query.next, '') : '';
  return (
    <Welcome
      step={step} termsAccepted={termsAccepted} aiConsent={granted('AI_PROCESSING')} emailUpdates={granted('EMAIL_UPDATES')}
      preferences={{ market: account.preferences.market, explainLevel: account.preferences.explainLevel }} starters={{ IN, US }} next={next || null}
      company={completed && watching ? picked ?? null : null} canUpload={uploadMode().available}
    />
  );
}
