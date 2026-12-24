import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PageHeader } from '@/components/shell/page-header';
import { ReportReview } from '@/features/documents/report-review';
import { requireUser } from '@/server/auth/session';
import { AppError } from '@/server/lib/errors';
import { getReportFigures } from '@/server/reports';

export const metadata: Metadata = { title: 'Figures from your report' };

export default async function ReportFiguresPage({ params }: { params: Promise<{ id: string }> }) {
  const [user, { id }] = await Promise.all([requireUser(), params]);
  const view = await getReportFigures(user.id, id).catch((e: unknown) => { if (e instanceof AppError && e.code === 'NOT_FOUND') notFound(); throw e; });
  return (
    <>
      <p className="mb-2 text-sm"><Link href="/documents" className="text-pen underline underline-offset-4">My documents</Link></p>
      <PageHeader title="Figures from your report" description={[view.title, view.company?.name].filter(Boolean).join(' · ')} />
      <ReportReview initial={view} />
    </>
  );
}
