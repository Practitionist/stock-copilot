import type { Metadata } from 'next';
import Link from 'next/link';
import { EmptyState } from '@/components/data/notes';
import { PageHeader } from '@/components/shell/page-header';
import { textLink } from '@/components/ui/styles';
import { NewTestQuestion, RunAll } from '@/features/admin/test-questions/forms';
import { VerdictBadges } from '@/features/admin/test-questions/verdict';
import { Section } from '@/features/settings/parts';
import { requireUser } from '@/server/auth/session';
import { listLensesForAdmin } from '@/server/lenses';
import { listTestQuestions } from '@/server/test-questions';

export const metadata: Metadata = { title: 'Test questions' };

export default async function TestQuestionsPage() {
  await requireUser(['business_admin']);
  const [questions, guides] = await Promise.all([listTestQuestions(), listLensesForAdmin()]);
  return (
    <>
      <PageHeader title="Test questions" description="Ask what a customer might ask, about a real company, and judge the answer. Customers never see these, and they use nobody’s allowance." />
      {questions.length === 0 ? <EmptyState title="No test questions yet">Write the first one below. Say what a good answer must cover, then run it.</EmptyState> : (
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
      <Section title="New test question" className="mt-8 border-t"><NewTestQuestion guides={guides.map(({ id, title }) => ({ id, title }))} /></Section>
    </>
  );
}
