import type { Period } from '@/components/charts/types';
import { marksInWords, type YearResult } from './reason-figures';

const COLOR: Record<YearResult, string> = { HOLDS: 'text-up', WEAKENING: 'text-warn', BROKEN: 'text-down', NO_DATA: 'text-ink-faint' };
/** The outlines of StatusMark at the size of a word, so a state looks alike everywhere and reads without colour. */
export function Mark({ result }: { result: YearResult }) {
  return (
    <svg aria-hidden viewBox="0 0 16 16" className={`size-3 shrink-0 ${COLOR[result]}`} fill="currentColor">
      {result === 'HOLDS' ? <circle cx="8" cy="8" r="7" /> : result === 'WEAKENING' ? <path d="M8 1 15.5 14.5H.5Z" />
        : result === 'BROKEN' ? <path d="M1 1h14v14H1Zm4 2.6L3.6 5 6.6 8l-3 3L5 12.4l3-3 3 3 1.4-1.4-3-3 3-3L11 3.6l-3 3Z" fillRule="evenodd" />
          : <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray="3 2.3" />}
    </svg>
  );
}
/** One mark per period, oldest first, with the first and last named. */
export function ReasonMarks({ periods, results }: { periods: readonly Period[]; results: readonly YearResult[] }) {
  return (
    <span className="tabular inline-flex items-center gap-2 text-[13px] whitespace-nowrap text-ink-faint">
      <span className="sr-only">{marksInWords(periods, results)}</span>
      <span aria-hidden>{periods[0].short}</span>
      <span aria-hidden className="flex gap-1.5">{results.map((r, i) => <Mark key={periods[i].label} result={r} />)}</span>
      <span aria-hidden>{periods.at(-1)!.short}</span>
    </span>
  );
}
export function MarksKey() {
  return (
    <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-ink-soft">
      <span>Each mark is one year or quarter against your limit:</span>
      {([['HOLDS', 'held'], ['WEAKENING', 'close or getting closer'], ['BROKEN', 'broken'], ['NO_DATA', 'no figure']] as const).map(([r, word]) => <span key={r} className="inline-flex items-center gap-1.5"><Mark result={r} />{word}</span>)}
    </p>
  );
}
