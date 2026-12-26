import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { PageHeader } from '@/components/shell/page-header';
import { SkeletonText } from '@/components/ui/skeleton';
import { instrumentsById } from '@/features/copilot/queries';
import { textLink } from '@/components/ui/styles';
import { backToQuestion, conversationId } from '@/features/documents/add-report';
import { OpenedLink } from '@/features/documents/opened-link';
import { DOCUMENT_TYPES } from '@/contracts';
import { DocumentList, UploadForm, type DocumentRow } from '@/features/documents/documents';
import { requireUser } from '@/server/auth/session';
import { db } from '@/server/db';
import { listUploads, uploadMode } from '@/server/filings';
import { incomingFolder } from '@/server/filings/upload-mode';
import { reportStatuses } from '@/server/reports';
import { WITHOUT_ACCOUNTS } from '@/server/reports/held';

export const metadata: Metadata = { title: 'My documents' };

export default async function DocumentsPage({ searchParams }: { searchParams: Promise<{ company?: string; from?: string }> }) {
  const [user, query] = await Promise.all([requireUser(), searchParams]);
  const from = conversationId(query.from);
  return (
    <>
      {from ? <p className="mb-3 text-sm"><Link href={backToQuestion(from)} className={textLink}>Back to your question</Link></p> : null}
      <PageHeader title="My documents" description="Add a company’s results, call transcript, presentation or annual report and ask about it. It can be any company. From an Indian annual report we can also take the figures for your charts, once you have checked them. Only you can see what you add." />
      <Suspense fallback={<SkeletonText lines={6} label="Loading your documents" />}><Documents userId={user.id} wanted={typeof query.company === 'string' ? query.company : null} from={from} /></Suspense>
    </>
  );
}

async function Documents({ userId, wanted, from }: { userId: string; wanted: string | null; from: string | null }) {
  const [uploads, figures, dates] = await Promise.all([listUploads(userId), reportStatuses(userId), db.filing.findMany({ where: { ownerUserId: userId }, select: { id: true, createdAt: true } })]);
  const { mode, available, maxBytes } = uploadMode();
  const ids = [...new Set([...uploads.flatMap((u) => u.instrumentId ?? []), ...(wanted ? [wanted] : [])])];
  const [found, open] = await Promise.all([instrumentsById(ids), db.instrument.findMany({ where: { AND: [{ id: { in: ids } }, WITHOUT_ACCOUNTS] }, select: { id: true } })]);
  // Of some banks we have only the ratios they printed. Their annual report still adds figures.
  const companies = new Map(found.map((i) => [i.id, { ...i, coverage: i.coverage && !open.some((o) => o.id === i.id) }]));
  const uploadedAt = new Map(dates.map((d) => [d.id, d.createdAt.toISOString()]));
  const rows = uploads.map((u): DocumentRow => ({ id: u.id, title: u.title, status: u.status, error: u.error, uploadedAt: uploadedAt.get(u.id) ?? null, company: u.instrumentId ? companies.get(u.instrumentId) ?? null : null, type: DOCUMENT_TYPES.find((t) => t === u.type) ?? 'OTHER', periodEnd: u.periodEnd, companyName: u.companyName ?? null, sourceUrl: u.sourceUrl, hasFile: u.hasFile, figures: u.instrumentId && companies.get(u.instrumentId)?.coverage ? 'COVERED' : figures.get(u.id) ?? null }));
  return (
    <>
      <section aria-labelledby="link" className="mb-10"><h2 id="link" className="mb-3 text-xl">Read it from a link</h2><OpenedLink companyId={wanted} from={from} needsFigures={wanted !== null && companies.get(wanted)?.coverage === false} /></section>
      <section aria-labelledby="upload"><h2 id="upload" className="mb-3 text-xl">Upload a report</h2><UploadForm key={wanted} config={{ mode, available, maxBytes, pathPrefix: incomingFolder(userId) }} company={wanted ? companies.get(wanted) ?? null : null} from={from} /></section>
      <section aria-labelledby="mine" className="mt-10">
        <h2 id="mine" className="mb-2 text-xl">Your documents</h2>
        {rows.length > 0 ? <DocumentList documents={rows} /> : <p className="border-y border-rule py-4 text-ink-soft">Nothing uploaded yet. A company&rsquo;s annual report is usually on its investor relations page.</p>}
      </section>
      <p className="mt-6 max-w-prose text-sm text-ink-soft">Your documents are private to your account. Of a document read from a link we keep the text and the link, not the file. When AI answers are on, the passages needed for a question are sent to the AI model that writes the answer. You can delete a document at any time.</p>
    </>
  );
}
