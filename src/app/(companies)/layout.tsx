import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import { PublicShell } from '@/components/shell/public-shell';
import { InvestorShell } from '@/features/inbox/investor-shell';
import { getVisitor } from '@/server/auth/session';
import { policy } from '@/server/policy';

/**
 * Company pages are public and in search results, and also a daily screen for members. Members keep their
 * navigation; everyone else, search engines included, gets the public frame.
 */
export default async function CompaniesLayout({ children }: { children: ReactNode }) {
  // A public page must still render when the sign-in lookup fails.
  const { user, unsure } = await getVisitor(await headers());
  if (user?.onboardingCompleted) return <div className="[--under-header:3.5rem]"><InvestorShell user={user}>{children}</InvestorShell></div>;
  return <PublicShell user={user} unsure={unsure} registrationNumber={policy().registrationNumber}>{children}</PublicShell>;
}
