import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PublicShell } from '@/components/shell/public-shell';
import { LinkButton } from '@/components/ui/button';
import { NO_DATABASE, withoutDatabase } from '@/lib/database-url';
import { policy } from '@/server/policy';

export const metadata: Metadata = { title: 'Not connected yet', robots: { index: false } };

/** What src/proxy.ts shows, with status 503, in place of any page that needs the database. Gone once there is one. */
export default function NotConnectedPage() {
  if (!withoutDatabase()) notFound();
  return (
    <PublicShell registrationNumber={policy().registrationNumber}>
      <div className="max-w-prose">
        <h1 className="text-3xl">{NO_DATABASE}</h1>
        <p className="mt-3 text-ink-soft">Company pages, boards, the screener and sign-in need the database, so they are switched off here. Nothing you type can be saved. The pages about the product work.</p>
        <LinkButton href="/" className="mt-6">Go to the start page</LinkButton>
      </div>
    </PublicShell>
  );
}
