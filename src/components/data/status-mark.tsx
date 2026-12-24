import type { ClaimStatus, ThesisStatusValue } from '@/contracts';
import { cn } from '@/lib/utils';

type Kind = 'intact' | 'watch' | 'broken' | 'none' | 'draft';
const MAP: Record<ThesisStatusValue | ClaimStatus, { kind: Kind; word: string }> = {
  INTACT: { kind: 'intact', word: 'Intact' }, HOLDS: { kind: 'intact', word: 'Intact' },
  WATCH: { kind: 'watch', word: 'Watch' }, WEAKENING: { kind: 'watch', word: 'Watch' },
  BROKEN: { kind: 'broken', word: 'Broken' },
  NO_DATA: { kind: 'none', word: 'No data' }, UNCHECKED: { kind: 'none', word: 'Not checked yet' },
  DRAFT: { kind: 'draft', word: 'Nothing to check yet' }, ARCHIVED: { kind: 'draft', word: 'Archived' },
};
const COLOR: Record<Kind, string> = { intact: 'text-up', watch: 'text-warn', broken: 'text-down', none: 'text-ink-faint', draft: 'text-ink-soft' };

/* A different outline per state, so it reads without colour. */
function Shape({ kind }: { kind: Kind }) {
  return (
    <svg aria-hidden viewBox="0 0 16 16" className="size-3.5 shrink-0" fill="currentColor">
      {kind === 'intact' ? <circle cx="8" cy="8" r="7" /> : null}
      {kind === 'watch' ? <path d="M8 1 15.5 14.5H.5Z" /> : null}
      {kind === 'broken' ? <path d="M1 1h14v14H1Zm4 2.6L3.6 5 6.6 8l-3 3L5 12.4l3-3 3 3 1.4-1.4-3-3 3-3L11 3.6l-3 3Z" fillRule="evenodd" /> : null}
      {kind === 'none' ? <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray="3 2.3" /> : null}
      {kind === 'draft' ? <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="2" /> : null}
    </svg>
  );
}
export function StatusMark({ status, className }: { status: ThesisStatusValue | ClaimStatus; className?: string }) {
  const { kind, word } = MAP[status];
  return <span className={cn('inline-flex items-center gap-1.5 text-sm font-semibold whitespace-nowrap', COLOR[kind], className)}><Shape kind={kind} />{word}</span>;
}
