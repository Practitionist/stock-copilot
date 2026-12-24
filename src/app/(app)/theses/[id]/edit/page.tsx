import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { PageHeader } from '@/components/shell/page-header';
import { ThesisEditor } from '@/features/thesis/editor';
import { toMeasures } from '@/features/thesis/measures';
import { aiReady, findThesis, toInputClaims } from '@/features/thesis/queries';
import { endSentence } from '@/lib/text';
import { requireUser } from '@/server/auth/session';
import { marketService } from '@/server/market';

export const metadata: Metadata = { title: 'Edit thesis' };

export default async function EditThesisPage({ params }: { params: Promise<{ id: string }> }) {
  const [user, { id }] = await Promise.all([requireUser(), params]);
  const thesis = await findThesis(user.id, id);
  if (!thesis) notFound();
  if (thesis.status === 'ARCHIVED') redirect(`/theses/${id}`);
  const [company, ai] = await Promise.all([marketService.getCompany(thesis.instrument.id), aiReady(user.id)]);
  return (
    <>
      <PageHeader title="Edit thesis" description={`${endSentence(thesis.instrument.name)} A reason keeps its past checks when you change its limit. A different measure starts a new reason.`} />
      <ThesisEditor thesisId={id} company={thesis.instrument} measures={company ? toMeasures(company) : []} initial={{ title: thesis.title, summary: thesis.summary, claims: toInputClaims(thesis) }} aiReady={ai} />
    </>
  );
}
