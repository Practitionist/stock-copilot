import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PageHeader } from '@/components/shell/page-header';
import { textLink } from '@/components/ui/styles';
import { backToQuestion, conversationId } from '@/features/documents/add-report';
import { ReportReview } from '@/features/documents/report-review';
import { requireUser } from '@/server/auth/session';
import { AppError } from '@/server/lib/errors';
import { getReportFigures } from '@/server/reports';

export const metadata: Metadata = { title: 'Figures from your report' };

export default async function ReportFiguresPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ from?: string }> }) {
  const [user, { id }, query] = await Promise.all([requireUser(), params, searchParams]);
  const from = conversationId(query.from);
  const view = await getReportFigures(user.id, id).catch((e: unknown) => { if (e instanceof AppError && e.code === 'NOT_FOUND') notFound(); throw e; });
  return (
    <>
      <p className="mb-2 text-sm"><Link href={from ? backToQuestion(from) : '/documents'} className={textLink}>{from ? 'Back to your question' : 'My documents'}</Link></p>
      <PageHeader title="Figures from your report" description={[view.title, view.company?.name].filter(Boolean).join(' · ')} />
      <ReportReview initial={view} from={from} />
    </>
  );
}
