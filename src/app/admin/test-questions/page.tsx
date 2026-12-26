import type { Metadata } from 'next';
import Link from 'next/link';
import { EmptyState } from '@/components/data/notes';
import { PageHeader } from '@/components/shell/page-header';
import { textLink } from '@/components/ui/styles';
import { NewTestQuestions } from '@/features/admin/samples/questions';
import { RunAll } from '@/features/admin/test-questions/forms';
import { VerdictBadges } from '@/features/admin/test-questions/verdict';
import { requireUser } from '@/server/auth/session';
import { listLensesForAdmin } from '@/server/lenses';
import { sampleQuestions } from '@/server/samples';
import { listTestQuestions } from '@/server/test-questions';

export const metadata: Metadata = { title: 'Test questions' };

export default async function TestQuestionsPage({ searchParams }: { searchParams: Promise<{ guide?: string | string[] }> }) {
  await requireUser(['business_admin']);
  const [questions, guides] = await Promise.all([listTestQuestions(), listLensesForAdmin()]);
  const [groups, { guide }] = await Promise.all([sampleQuestions(guides, questions), searchParams]);
  return (
    <>
      <PageHeader title="Test questions" description="Ask what a customer might ask, about a real company, and judge the answer. Customers never see these, and running them does not use up anyone’s monthly answers." actions={questions.length && groups.length ? <a href="#samples" className={`flex min-h-11 items-center ${textLink}`}>Start from a sample</a> : null} />
      {questions.length === 0 ? <EmptyState title="No test questions yet">{groups.length ? 'Start from a sample below, or write your own.' : 'Write the first one below.'} Say what a good answer must cover, then run it.</EmptyState> : (
        <div className="flex flex-col gap-4">
          <RunAll questions={questions.map(({ id, question }) => ({ id, question }))} />
          <ul className="border-t border-rule">
            {questions.map((q) => (
              <li key={q.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-b border-rule py-3">
                <span className="min-w-0 flex-1 basis-72">
                  <Link href={`/admin/test-questions/${q.id}`} className={`font-semibold break-words ${textLink}`}>{q.question}</Link>
                  <span className="block text-sm text-ink-soft">{q.company} · {q.guide ? `Guide: ${q.guide}` : 'No guide'}</span>
                </span>
                <VerdictBadges q={q} />
              </li>
            ))}
          </ul>
        </div>
      )}
      <NewTestQuestions guides={guides.map(({ id, title }) => ({ id, title }))} groups={groups} guideId={guides.find((g) => g.id === guide)?.id} />
    </>
  );
}
