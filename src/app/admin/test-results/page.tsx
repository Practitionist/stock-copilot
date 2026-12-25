import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHeader } from '@/components/shell/page-header';
import { textLink } from '@/components/ui/styles';
import { TestAnswer } from '@/features/admin/test-questions/answer';
import { VerdictBadges } from '@/features/admin/test-questions/verdict';
import { formatDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { requireUser } from '@/server/auth/session';
import { listTestQuestions, type TestQuestionView } from '@/server/test-questions';

export const metadata: Metadata = { title: 'Test results' };
const FILTERS = [['', 'All', () => true], ['needs-work', 'Needs work', (q) => q.verdict === 'NEEDS_WORK'], ['good', 'Good', (q) => q.verdict === 'GOOD'], ['not-judged', 'Not judged', (q) => q.verdict === null]] as const satisfies readonly (readonly [string, string, (q: TestQuestionView) => boolean])[];

/** Read only. These questions are staff tests, so their words may be shown here. What customers ask is hidden from staff everywhere. */
export default async function TestResultsPage({ searchParams }: { searchParams: Promise<{ show?: string | string[] }> }) {
  await requireUser(['staff_engineer']);
  const [{ show }, all] = await Promise.all([searchParams, listTestQuestions({ answers: true })]);
  const [chosen, , matches] = FILTERS.find(([key]) => key === show) ?? FILTERS[0];
  const questions = all.filter(matches);
  return (
    <>
      <PageHeader title="Test results" description="How the business team judged the answers to its own test questions. No customer’s question is shown here." />
      <nav aria-label="Show" className="mb-4 flex flex-wrap gap-x-1">
        {FILTERS.map(([key, label, match]) => (
          <Link key={key} href={key ? `/admin/test-results?show=${key}` : '/admin/test-results'} aria-current={key === chosen ? 'page' : undefined} className={cn('tabular inline-flex min-h-11 items-center rounded-md px-3 text-sm text-ink-soft hover:bg-sunken hover:text-ink sm:min-h-9', key === chosen && 'bg-pen-wash font-semibold text-ink')}>{label} ({all.filter(match).length})</Link>
        ))}
      </nav>
      {questions.length === 0 ? <p>{all.length ? 'None to show.' : 'The business team has not written any test questions yet.'}</p> : (
        <ul className="border-t border-rule">
          {questions.map((q) => (
            <li key={q.id} className="flex flex-col gap-2 border-b border-rule py-4">
              <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-1">
                <h2 className="min-w-0 flex-1 basis-72 text-lg break-words">{q.question}</h2>
                <VerdictBadges q={q} />
              </div>
              <p className="text-sm text-ink-soft">{q.company} · {q.answeredAt ? `${q.answeredWith ? `Guide: ${q.answeredWith}` : 'No guide'} · Run ${formatDateTime(q.answeredAt)}` : q.guide ? `Guide: ${q.guide}` : 'No guide'}</p>
              {q.note ? <p className="max-w-prose break-words"><strong>Note:</strong> {q.note}</p> : null}
              {q.previousNote ? <p className="max-w-prose text-sm break-words text-ink-soft">Note on the earlier answer: {q.previousNote}</p> : null}
              {q.runId ? <p><Link href={`/admin/runs/${q.runId}`} className={textLink}>Open the AI run<span className="sr-only"> for {q.question}</span></Link></p> : null}
              {q.answer ? (
                <details>
                  <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-pen sm:min-h-8">What it had to cover, and the answer</summary>
                  <p className="mb-4 max-w-prose break-words whitespace-pre-wrap"><strong>A good answer must cover:</strong> {q.mustCover}</p>
                  <div className="max-w-2xl"><TestAnswer answer={q.answer} /></div>
                </details>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
