import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import { PageHeader } from '@/components/shell/page-header';
import { LinkButton } from '@/components/ui/button';
import { textLink } from '@/components/ui/styles';
import { CorrectDetails } from '@/features/documents/details-form';
import { DeleteDocument } from '@/features/documents/documents';
import { askHref, factsOf, FirstQuestions, OpeningPoints } from '@/features/documents/opening-view';
import { requireUser } from '@/server/auth/session';
import { SaidTable } from '@/features/documents/said-table';
import { getDocument, saidAndReported } from '@/server/filings';
import { AppError } from '@/server/lib/errors';

export const metadata: Metadata = { title: 'Your document' };

export default async function DocumentPage({ params }: { params: Promise<{ id: string }> }) {
  const [user, { id }] = await Promise.all([requireUser(), params]);
  const d = await getDocument(user.id, id).catch((e: unknown) => { if (e instanceof AppError && e.code === 'NOT_FOUND') notFound(); throw e; });
  const together = [d, ...d.siblings].slice(0, 5);
  return (
    <>
      <p className="mb-2 text-sm"><Link href="/documents" className={textLink}>My documents</Link></p>
      <PageHeader title={d.title} description={factsOf(d)} />
      <div className="mb-8 flex flex-wrap items-center gap-2">
        <CorrectDetails document={d} />
        {d.sourceUrl ? <a href={d.sourceUrl} target="_blank" rel="noreferrer" className={`${textLink} px-2 text-sm`}>Open it on its website<span className="sr-only"> in a new tab</span></a> : null}
        {d.hasFile ? <a href={`/api/documents/${encodeURIComponent(d.id)}/file`} className={`${textLink} px-2 text-sm`}>Download</a> : null}
        <DeleteDocument id={d.id} title={d.title} then="/documents" />
      </div>
      {!d.company || (!d.periodEnd && d.type !== 'OTHER') ? <p className="mb-8 rounded-lg bg-sunken px-4 py-3">{!d.company ? 'Whose document is this? We could not tell for sure.' : 'Which period is it about? We could not tell for sure.'} Answers and comparisons work better when you add it under “Correct the details”.</p> : null}
      {d.type === 'ANNUAL_REPORT' ? <p className="mb-8 rounded-lg bg-sunken px-4 py-3">What should you look at twice in this report? <Link href={`/documents/${encodeURIComponent(d.id)}/warnings`} className={textLink}>See what its own pages say</Link>, with the page for each.</p> : null}
      {d.compare ? <p className="mb-8 rounded-lg bg-sunken px-4 py-3">{d.compare}: <a href="#said" className={textLink}>compare what was said with what followed</a>.</p> : null}
      <div className="grid gap-10 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <section aria-labelledby="inside"><h2 id="inside" className="mb-2 text-xl">What is in it</h2><OpeningPoints document={d} /></section>
        <section aria-labelledby="ask">
          <h2 id="ask" className="mb-3 text-xl">Ask about it</h2>
          <FirstQuestions document={d} />
          {d.siblings.length ? <p className="mt-6 text-sm">You have {d.siblings.length} more of the same kind for this company. <LinkButton href={askHref(together.map((x) => x.id))} variant="secondary" size="sm" className="mt-2">Ask about {together.length === 2 ? 'both' : `these ${together.length}`} together</LinkButton></p> : null}
          {d.type === 'ANNUAL_REPORT' ? <p className="mt-6 text-sm text-ink-soft">For charts and ratios you can also <Link href={`/documents/${encodeURIComponent(d.id)}/figures`} className={textLink}>get its figures</Link>.{d.hasFile ? '' : ' To show you the page beside each figure we then fetch the report again and keep that copy until you delete it here.'}</p> : null}
        </section>
      </div>
      {d.compare ? <Suspense fallback={<p role="status" className="mt-12 text-ink-soft">Comparing what was said with what followed</p>}><Said userId={user.id} id={d.id} /></Suspense> : null}
    </>
  );
}

async function Said({ userId, id }: { userId: string; id: string }) {
  const view = await saidAndReported(userId, id);
  return view ? <SaidTable view={view} /> : null;
}
