import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import { PublicShell } from '@/components/shell/public-shell';
import { getVisitor } from '@/server/auth/session';
import { policy } from '@/server/policy';

export default async function PublicLayout({ children }: { children: ReactNode }) {
  // A public page must still render when the sign-in lookup fails.
  const { user, unsure } = await getVisitor(await headers());
  return <PublicShell user={user} unsure={unsure} registrationNumber={policy().registrationNumber}>{children}</PublicShell>;
}
