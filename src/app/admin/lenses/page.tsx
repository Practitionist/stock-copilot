import type { Metadata } from 'next';
import Link from 'next/link';
import { EmptyState } from '@/components/data/notes';
import { PageHeader } from '@/components/shell/page-header';
import { Badge } from '@/components/ui/badge';
import { textLink } from '@/components/ui/styles';
import { NewLens } from '@/features/admin/lenses/editor';
import { Section } from '@/features/settings/parts';
import { requireUser } from '@/server/auth/session';
import { listLensesForAdmin } from '@/server/lenses';

export const metadata: Metadata = { title: 'Guides' };

export default async function LensesPage() {
  await requireUser(['business_admin']);
  const lenses = await listLensesForAdmin();
  return (
    <>
      <PageHeader title="Guides" description="A guide tells the AI what to look at first, such as bad loans for a bank. Customers can choose a guide once it is live, and it can go live only after it passes its check." />
      {lenses.length === 0 ? <EmptyState title="No guides yet">Create the first one below. It starts as a draft.</EmptyState> : (
        <ul>
          {lenses.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-rule py-3">
              <span className="min-w-0">
                <Link href={`/admin/lenses/${l.id}`} className={`font-semibold ${textLink}`}>{l.title}</Link>
                <span className="block text-sm text-ink-soft">{l.description}</span>
              </span>
              {l.activeVersion ? <Badge tone="up">Version {l.activeVersion} live</Badge> : <Badge>Not live</Badge>}
            </li>
          ))}
        </ul>
      )}
      <Section title="New guide" className="mt-8 border-t"><NewLens /></Section>
    </>
  );
}
