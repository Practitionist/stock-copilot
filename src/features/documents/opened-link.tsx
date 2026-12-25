'use client';
import { useRouter } from 'next/navigation';
import { backToQuestion } from './add-report';
import { LinkForm } from './link-form';

/** On the page of documents: opens what was read, or goes back to the question that sent the person here. */
export function OpenedLink({ companyId, from, needsFigures }: { companyId: string | null; from: string | null; /** The question was about a company we hold no accounts of. */ needsFigures: boolean }) {
  const router = useRouter();
  return <LinkForm companyId={companyId} onRead={(d) => { const page = `/documents/${encodeURIComponent(d.id)}`; router.push(!from ? page : needsFigures ? `${page}/figures?from=${encodeURIComponent(from)}` : backToQuestion(from)); router.refresh(); }} />;
}
