'use client';
import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { useHydrated } from '@/components/shell/use-hydrated';
import { Button } from '@/components/ui/button';
import { textLink } from '@/components/ui/styles';
import { NewTestQuestion } from '@/features/admin/test-questions/forms';
import { Section } from '@/features/settings/parts';
import type { SampleQuestionGroup, SampleQuestionView } from '@/server/samples';

const TESTS: Record<SampleQuestionView['tests'], string> = { figures: 'Asks for figures', missing: 'Asks for something we may not have', 'wrong assumption': 'Has a wrong assumption in it', tip: 'Asks for a tip' };

/** The samples and the form they fill in. Nothing is saved until the person presses Save. */
export function NewTestQuestions({ guides, groups, guideId }: { guides: readonly { id: string; title: string }[]; groups: readonly SampleQuestionGroup[]; /** Chosen on the page the person came from. */ guideId?: string }) {
  const hydrated = useHydrated();
  const [picked, setPicked] = useState<{ sample: SampleQuestionView; lensId: string | null; n: number } | null>(null);
  return (
    <>
      {groups.length ? (
        <Section id="samples" title="Start from a sample" description="Choosing one fills in the form below. Change anything you like before you save it." className="mt-8 border-t">
          <div className="border-t border-rule">
            {groups.map((g) => (
              <details key={g.guide} open={g.lensId !== null && g.lensId === guideId} className="group border-b border-rule">
                <summary className="flex min-h-11 cursor-pointer items-center gap-2 py-2 font-semibold text-pen"><ChevronRight aria-hidden className="size-4 shrink-0 transition-transform group-open:rotate-90" />{g.guide} ({g.questions.length})</summary>
                {g.lensId ? null : <p className="pb-2 text-sm text-ink-soft">You do not have this guide yet. <Link href="/admin/lenses#samples" className={textLink}>Add it from the samples</Link> to try these questions with it.</p>}
                <ul>
                  {g.questions.map((q) => (
                    <li key={q.key} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 border-t border-rule py-3">
                      <div className="min-w-0 flex-1 basis-72">
                        <p className="font-semibold break-words">{q.question}</p>
                        <p className="text-sm text-ink-soft">{q.company.name} · {q.level} · {TESTS[q.tests]}</p>
                        <p className="mt-1 max-w-prose text-sm"><strong>Good:</strong> {q.good}</p>
                        <p className="max-w-prose text-sm"><strong>Needs work:</strong> {q.bad}</p>
                        {q.usedId ? <p className="mt-1 text-sm">Already in your test questions. <Link href={`/admin/test-questions/${q.usedId}`} className={textLink}>Open it<span className="sr-only">: {q.question}</span></Link></p> : null}
                      </div>
                      <Button variant="secondary" size="sm" disabled={!hydrated} onClick={() => setPicked((p) => ({ sample: q, lensId: g.lensId, n: (p?.n ?? 0) + 1 }))}>{q.usedId ? 'Use it again' : 'Use this sample'}<span className="sr-only">: {q.question}</span></Button>
                    </li>
                  ))}
                </ul>
              </details>
            ))}
          </div>
        </Section>
      ) : null}
      <Section id="new" title="New test question" className="border-t">
        <NewTestQuestion key={picked?.n ?? 0} guides={guides} sample={picked?.sample} guideId={picked ? picked.lensId ?? undefined : guideId} />
      </Section>
    </>
  );
}
