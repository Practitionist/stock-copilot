import type { ReactNode } from 'react';
import { SourceChip } from '@/components/data/citation-mark';
import { StatusMark } from '@/components/data/status-mark';
import type { ClaimView } from '@/contracts';
import { formatDate, formatDateTime } from '@/lib/format';
import { readableQuote } from '@/lib/text';

type Check = ClaimView['history'][number];
function Entry({ check }: { check: Check }) {
  return (
    <div className="min-w-0">
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1"><StatusMark status={check.result} /><time dateTime={check.checkedAt} className="text-[13px] text-ink-faint">{formatDateTime(check.checkedAt)}</time></p>
      <p className="mt-1 break-words text-ink-soft">{check.explanation}</p>
      {check.evidence.length > 0 ? <p className="mt-1"><SourceChip citations={check.evidence} /></p> : null}
    </div>
  );
}

/** Repeated identical results are folded into one line, so a change is easy to spot. */
export function foldHistory(history: readonly Check[]): { check: Check; times: number; since: string }[] {
  const out: { check: Check; times: number; since: string }[] = [];
  for (const check of history) {
    const last = out.at(-1);
    if (last && last.check.result === check.result && last.check.explanation === check.explanation) { last.times += 1; last.since = check.checkedAt; } else out.push({ check, times: 1, since: check.checkedAt });
  }
  return out;
}

/** What filings said about a reason in words, newest first. */
function EvidenceOverTime({ history }: { history: readonly Check[] }) {
  const read = foldHistory(history).filter(({ check }) => check.evidence.length > 0);
  return (
    <div className="border-t border-rule-strong pt-3">
      <h4 className="text-[1.375rem] leading-tight">What the filings said</h4>
      {read.length === 0 ? <p className="mt-2 max-w-prose text-ink-soft">Nothing yet. This reason is in words, so it is checked by reading filings. When one speaks to it, the exact words and the date are kept here.</p> : (
        <ol className="mt-3 border-l border-rule-strong">
          {read.map(({ check }) => (
            <li key={check.checkedAt} className="relative pb-5 pl-5 last:pb-1">
              <span aria-hidden className="absolute top-2 -left-[4.5px] size-2 rounded-full bg-ink-soft" />
              <p className="flex flex-wrap items-center gap-x-3"><StatusMark status={check.result} /><time dateTime={check.checkedAt} className="text-[13px] text-ink-faint">{formatDate(check.checkedAt)}</time></p>
              {check.evidence.map((e) => (e.type === 'passage' ? <blockquote key={e.id} className="mt-1 font-display text-lg leading-snug break-words">&ldquo;{readableQuote(e.quote)}&rdquo;</blockquote> : null))}
              <p className="mt-1"><SourceChip citations={check.evidence} /></p>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** One reason: the words and the latest check on the left, the picture beside it. */
export function Claim({ claim, n, picture }: { claim: ClaimView; n: number; /** The chart of a number reason. */ picture: ReactNode }) {
  const [latest, ...older] = foldHistory(claim.history);
  return (
    <li className="grid gap-x-10 gap-y-5 py-8 lg:grid-cols-[minmax(0,19rem)_minmax(0,1fr)]">
      <div className="min-w-0">
        <StatusMark status={claim.status} className="text-base" />
        <h3 className="mt-1 text-[1.375rem] leading-snug break-words"><span className="text-ink-faint">{n}.</span> {claim.text}</h3>
        <div className="mt-2">
          {latest ? (
            <>
              <p className="break-words">{latest.check.explanation}</p>
              {latest.check.evidence.length > 0 ? <p className="mt-2 text-sm text-ink-soft">{claim.kind === 'TEXT' ? 'Read in' : 'Figure from'} <SourceChip citations={latest.check.evidence} /></p> : null}
              <p className="mt-2 text-[13px] text-ink-faint">Checked {formatDateTime(latest.check.checkedAt)}{latest.times > 1 && formatDate(latest.since) !== formatDate(latest.check.checkedAt) ? `. Same result since ${formatDate(latest.since)}` : ''}</p>
              {latest.check.result === 'NO_DATA' && claim.status !== 'NO_DATA' ? <p className="mt-1 text-sm text-ink-soft">The mark shows the last check that found something.</p> : null}
            </>
          ) : <p className="text-ink-soft">Not checked yet.</p>}
          {older.length > 0 ? (
            <details className="mt-1">
              <summary className="min-h-11 cursor-pointer py-3 text-sm text-pen sm:min-h-0 sm:py-2">Earlier checks ({older.length})</summary>
              <ol className="space-y-4 pb-2">{older.map((h) => <li key={h.check.checkedAt}><Entry check={h.check} /></li>)}</ol>
            </details>
          ) : null}
        </div>
      </div>
      <div className="min-w-0">{claim.kind === 'TEXT' ? <EvidenceOverTime history={claim.history} /> : picture}</div>
    </li>
  );
}
