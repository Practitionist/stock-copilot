import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import { PublicShell } from '@/components/shell/public-shell';
import { NO_DATABASE, withoutDatabase } from '@/lib/database-url';
import { getVisitor } from '@/server/auth/session';
import { policy } from '@/server/policy';

export default async function PublicLayout({ children }: { children: ReactNode }) {
  // A public page must still render when the sign-in lookup fails.
  const { user, unsure } = await getVisitor(await headers());
  const notice = withoutDatabase() ? `${NO_DATABASE}. You can read about the product, but company data, plans and sign-in are switched off.` : undefined;
  return <PublicShell notice={notice} user={user} unsure={unsure} registrationNumber={policy().registrationNumber}>{children}</PublicShell>;
}
