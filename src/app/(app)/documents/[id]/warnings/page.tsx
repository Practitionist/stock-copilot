import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PageHeader } from '@/components/shell/page-header';
import { textLink } from '@/components/ui/styles';
import { WarningsPage } from '@/features/documents/warnings-view';
import { requireUser } from '@/server/auth/session';
import { getWarnings } from '@/server/filings';
import { AppError } from '@/server/lib/errors';

export const metadata: Metadata = { title: 'What to look at twice' };

export default async function DocumentWarningsPage({ params }: { params: Promise<{ id: string }> }) {
  const [user, { id }] = await Promise.all([requireUser(), params]);
  const view = await getWarnings(user.id, id).catch((e: unknown) => { if (e instanceof AppError && e.code === 'NOT_FOUND') notFound(); throw e; });
  return (
    <>
      <p className="mb-2 text-sm"><Link href={`/documents/${encodeURIComponent(id)}`} className={textLink}>{view.document.title}</Link></p>
      <PageHeader title="What to look at twice" description={view.document.title} />
      <WarningsPage view={view} />
    </>
  );
}
