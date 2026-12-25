import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PageHeader } from '@/components/shell/page-header';
import { textLink } from '@/components/ui/styles';
import { LensEditor } from '@/features/admin/lenses/editor';
import { requireUser } from '@/server/auth/session';
import { getLensForAdmin } from '@/server/lenses';
import { AppError } from '@/server/lib/errors';

export const metadata: Metadata = { title: 'Guide' };

export default async function LensPage({ params }: { params: Promise<{ id: string }> }) {
  await requireUser(['business_admin']);
  const lens = await getLensForAdmin((await params).id).catch((e: unknown) => { if (e instanceof AppError && e.code === 'NOT_FOUND') return notFound(); throw e; });
  return (
    <>
      <PageHeader title={lens.title} description={<>{lens.description} <Link href="/admin/lenses" className={textLink}>All guides</Link></>} />
      <LensEditor key={lens.versions.length} lens={lens} />
    </>
  );
}
