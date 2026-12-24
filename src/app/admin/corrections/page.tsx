import type { Metadata } from 'next';
import { PageHeader } from '@/components/shell/page-header';
import { CorrectionForm } from '@/features/admin/correction-forms';
import { Section } from '@/features/settings/parts';
import { formatDate } from '@/lib/format';
import { listCorrections } from '@/server/admin';
import { requireUser } from '@/server/auth/session';

export const metadata: Metadata = { title: 'Corrections' };

export default async function CorrectionsPage() {
  await requireUser(['business_admin']);
  const { corrections } = await listCorrections();
  return (
    <>
      <PageHeader title="Corrections" description="Mistakes we found and fixed. Published ones appear on the public corrections page." />
      <Section title="Add a correction"><CorrectionForm /></Section>
      <Section title="Recorded">
        {corrections.length === 0 ? <p className="text-ink-soft">None recorded.</p> : corrections.map((c) => (
          <details key={c.id} className="border-b border-rule">
            <summary className="flex min-h-11 cursor-pointer items-center gap-2 font-semibold">{c.title} <span className="font-normal text-ink-soft">{formatDate(c.occurredAt)} · {c.published ? 'Published' : 'Draft'}</span></summary>
            <div className="pb-4"><CorrectionForm correction={{ ...c, occurredAt: c.occurredAt.toISOString(), fixedAt: c.fixedAt?.toISOString() ?? null }} /></div>
          </details>
        ))}
      </Section>
    </>
  );
}
