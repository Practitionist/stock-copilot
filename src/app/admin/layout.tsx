import type { Metadata } from 'next';
import { BRAND } from '@/lib/brand';
import type { ReactNode } from 'react';
import { AdminShell } from '@/components/shell/admin-shell';
import { requireUser } from '@/server/auth/session';

export const metadata: Metadata = { title: { default: 'Admin', template: `%s · Admin · ${BRAND.name}` }, robots: { index: false } };

/** A staff account without two-factor is sent to set it up. Each page checks its own role as well. */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const user = await requireUser(['business_admin', 'staff_engineer']);
  return <AdminShell user={user}>{children}</AdminShell>;
}
