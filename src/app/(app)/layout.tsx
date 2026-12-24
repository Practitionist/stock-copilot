import type { ReactNode } from 'react';
import { InvestorShell } from '@/features/inbox/investor-shell';
import { OnboardingGate } from '@/features/onboarding/gate';
import { WelcomeFrame } from '@/features/onboarding/frame';
import { requireUser } from '@/server/auth/session';

export default async function InvestorLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  if (!user.onboardingCompleted) return <WelcomeFrame><OnboardingGate>{children}</OnboardingGate></WelcomeFrame>;
  return <InvestorShell user={user}>{children}</InvestorShell>;
}
