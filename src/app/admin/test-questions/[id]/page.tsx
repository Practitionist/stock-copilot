import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PageHeader } from '@/components/shell/page-header';
import { textLink } from '@/components/ui/styles';
import { TestAnswer } from '@/features/admin/test-questions/answer';
import { Figures } from '@/features/admin/samples/figures';
import { DeleteTestQuestion, JudgeForm, RunTestQuestion } from '@/features/admin/test-questions/forms';
import { VERDICT, VerdictBadges } from '@/features/admin/test-questions/verdict';
import { Section } from '@/features/settings/parts';
import { formatDateTime } from '@/lib/format';
import { requireUser } from '@/server/auth/session';
import { AppError } from '@/server/lib/errors';
import { figuresForQuestion } from '@/server/samples';
import { getTestQuestion } from '@/server/test-questions';

export const metadata: Metadata = { title: 'Test question' };

export default async function TestQuestionPage({ params }: { params: Promise<{ id: string }> }) {
  await requireUser(['business_admin']);
  const { id } = await params;
  const [q, figures] = await Promise.all([getTestQuestion(id).catch((e: unknown) => { if (e instanceof AppError && e.code === 'NOT_FOUND') return notFound(); throw e; }), figuresForQuestion(id)]);
  return (
    <>
      <PageHeader title={q.question} description={<>{q.company} · {q.guideId ? <>Guide: <Link href={`/admin/lenses/${q.guideId}`} className={textLink}>{q.guide}</Link></> : 'No guide'} · <Link href="/admin/test-questions" className={textLink}>All test questions</Link></>} />
      <div>
        <Section title="A good answer must cover"><p className="max-w-prose break-words whitespace-pre-wrap">{q.mustCover}</p>{figures ? <Figures figures={figures} /> : null}</Section>
        <Section title="Answer" description={q.answeredAt ? `Written ${formatDateTime(q.answeredAt)}${q.answeredWith ? ` with the guide ${q.answeredWith}` : ' without a guide'}.` : 'Not run yet. The answer is a quick answer, checked the same way as a customer’s. The board is not drawn here.'}>
          <RunTestQuestion id={q.id} again={q.answeredAt !== null} />
          {q.answer ? <div className="max-w-2xl"><TestAnswer key={q.answeredAt} answer={q.answer} /></div> : null}
        </Section>
        {q.answer ? (
          <Section title="Your verdict" description="Does it cover what you asked for, and is it right?">
            <VerdictBadges q={q} />
            {q.previousVerdict && q.previousNote ? <p className="max-w-prose text-sm break-words text-ink-soft">Note on the earlier answer ({VERDICT[q.previousVerdict].toLowerCase()}): “{q.previousNote}”</p> : null}
            <JudgeForm key={q.answeredAt} q={q} />
          </Section>
        ) : null}
        <Section title="Delete"><DeleteTestQuestion id={q.id} /></Section>
      </div>
    </>
  );
}
