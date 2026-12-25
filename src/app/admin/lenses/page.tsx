import type { Metadata } from 'next';
import Link from 'next/link';
import { EmptyState } from '@/components/data/notes';
import { PageHeader } from '@/components/shell/page-header';
import { Badge } from '@/components/ui/badge';
import { textLink } from '@/components/ui/styles';
import { NewLens } from '@/features/admin/lenses/editor';
import { SampleGuides } from '@/features/admin/samples/guides';
import { Section } from '@/features/settings/parts';
import { requireUser } from '@/server/auth/session';
import { listLensesForAdmin } from '@/server/lenses';
import { sampleGuides } from '@/server/samples';

export const metadata: Metadata = { title: 'Guides' };

export default async function LensesPage() {
  await requireUser(['business_admin']);
  const lenses = await listLensesForAdmin();
  return (
    <>
      <PageHeader title="Guides" description="A guide tells the AI what to look at first, such as bad loans for a bank. Customers can choose a guide once it is live, and it can go live only after it passes its check." actions={lenses.length ? <a href="#samples" className={`flex min-h-11 items-center ${textLink}`}>Start from a sample</a> : null} />
      {lenses.length === 0 ? <EmptyState title="No guides yet">Start from a sample below, or write your own. Either way it starts as a draft that only you and your team can see.</EmptyState> : (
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
      <Section id="samples" title="Start from a sample" description="Choosing one makes a draft with this text. Change it as you like. Customers see nothing until you make it live." className="mt-8 border-t"><SampleGuides samples={sampleGuides(lenses)} /></Section>
      <Section title="New guide" className="border-t"><NewLens /></Section>
    </>
  );
}
