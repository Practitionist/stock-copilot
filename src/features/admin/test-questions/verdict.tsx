import { Badge } from '@/components/ui/badge';
import type { TestQuestionView } from '@/server/test-questions';

export const VERDICT = { GOOD: 'Good', NEEDS_WORK: 'Needs work' } as const;

/** The verdict on the latest answer, and the one before it, so an answer that got worse stands out. */
export function VerdictBadges({ q }: { q: Pick<TestQuestionView, 'verdict' | 'previousVerdict' | 'answeredAt' | 'running'> }) {
  return (
    <span className="flex flex-wrap items-center gap-2">
      {q.running ? <Badge>Being answered</Badge> : q.verdict ? <Badge tone={q.verdict === 'GOOD' ? 'up' : 'down'}>{VERDICT[q.verdict]}</Badge> : q.answeredAt ? <Badge tone="warn">Not judged</Badge> : <Badge>Not run yet</Badge>}
      {q.previousVerdict ? <span className="text-sm text-ink-soft">Before: {VERDICT[q.previousVerdict]}</span> : null}
    </span>
  );
}
