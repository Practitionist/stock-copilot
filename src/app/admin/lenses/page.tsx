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

export const metadata: Metadata = { title: 'Lenses' };

export default async function LensesPage() {
  await requireUser(['business_admin']);
  const lenses = await listLensesForAdmin();
  return (
    <>
      <PageHeader title="Lenses" description="A lens tells the copilot which evidence to look at first. Only a version that passed its test can be live." />
      {lenses.length === 0 ? <EmptyState title="No lenses yet">Create the first one below. It starts as a draft.</EmptyState> : (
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
      <Section title="New lens" className="mt-8 border-t"><NewLens /></Section>
    </>
  );
}
