'use client';
import { Check, ChevronRight, Copy, PanelRight } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { AnswerView } from '@/components/data/answer-view';
import { EvidenceSheet } from '@/components/data/evidence-sheet';
import { AiDisclosure, DataGapNote } from '@/components/data/notes';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/toast';
import { alignQuotes, splitFacts } from './facts-table';
import { FactsView } from './facts-view';
import { DoneSteps } from './progress';
import { answerToText, sourceNumbers, splitGaps, type AnswerMessage } from './answer-text';

export interface AnswerProps {
  message: AnswerMessage;
  question?: string;
  /** The person asked for terms to be explained. */
  plainWords: boolean;
  depth?: 'quick' | 'deep';
  onFollowUp: (question: string) => void;
  /** Steps taken while this page was open. */
  steps?: readonly string[];
  /** Shows a change on the board. Null when there is no board to show. */
  onShow: ((change: string) => void) | null;
  /** Said after the answer, for example how to add a report we lack. */
  offer?: ReactNode;
  /** Set when only the missing consent kept AI from answering, and it has been given since. */
  onAgain?: () => void;
}

const Lead = ({ children }: { children: string }) => <p className="text-sm text-ink-soft">{children}</p>;

/** What this answer did to the board. Each line leads to the block it is about. */
function BoardChanges({ changes, onShow }: { changes: readonly string[]; onShow: ((change: string) => void) | null }) {
  // A board that was just made has a name because it is new. That is not news.
  const said = changes.length > 2 ? changes.filter((c) => !c.startsWith('Named the board')) : changes;
  if (!said.length) return null;
  return (
    <ul aria-label="Changes to the board" className="text-sm">
      {said.map((c, i) => (
        <li key={`${i}-${c}`}>
          {onShow ? <button type="button" onClick={() => onShow(c)} className="group -mx-1.5 flex min-h-11 w-full items-start gap-2 rounded-md px-1.5 py-2.5 text-left hover:bg-sunken sm:min-h-7 sm:py-1"><PanelRight aria-hidden className="mt-0.5 size-4 shrink-0 text-pen" /><span className="min-w-0 group-hover:underline">{c}<span className="sr-only">. Show it on the board</span></span></button>
            : <span className="flex items-start gap-2 py-1.5"><PanelRight aria-hidden className="mt-0.5 size-4 shrink-0 text-ink-faint" />{c}</span>}
        </li>
      ))}
    </ul>
  );
}

export function AnswerMessageView({ message: stored, question, plainWords, depth, onFollowUp, steps = [], onShow, offer, onAgain }: AnswerProps) {
  const { outcome } = stored;
  const message = outcome === 'FACTS_ONLY' ? { ...stored, citations: alignQuotes(stored.answer, stored.citations) } : stored;
  const { reframeNote, reason, notes, gaps } = splitGaps(message);
  const answer = { ...message.answer, gaps };
  const numbers = sourceNumbers(message);
  const cited = message.citations.filter((c) => numbers.has(c.id)).sort((a, b) => numbers.get(a.id)! - numbers.get(b.id)!);

  if (outcome === 'DECLINED') {
    return (
      <div className="space-y-3">
        <p>{answer.headline}</p>
        {answer.gaps.map((g) => <p key={g} className="text-ink-soft">{g}</p>)}
        <FollowUps title="You could ask instead" items={answer.followUps} onPick={onFollowUp} />
        <p className="text-[13px] text-ink-faint">This did not use your allowance.</p>
        <AiDisclosure text={message.disclosure} />
      </div>
    );
  }
  const changes = message.board?.changes ?? [];
  // Nothing was written, so there is nothing to cite, copy or disclose.
  if (outcome === 'BOARD_EDIT') {
    return (
      <div className="space-y-1">
        {changes.length ? <BoardChanges changes={changes} onShow={onShow} /> : <p>{answer.headline}</p>}
        {[...notes, ...answer.gaps].map((g) => <p key={g} className="text-sm text-ink-soft">{g}</p>)}
      </div>
    );
  }
  const view = (sections: typeof answer.sections, gaps: string[] = []) => <FactsView answer={{ ...answer, sections, gaps }} citations={message.citations} numbers={numbers} plainWords={plainWords} />;
  const { figures, words } = splitFacts(answer, message.citations);
  return (
    <div className="space-y-4">
      <DoneSteps steps={steps} />
      {reframeNote ? <Lead>{reframeNote}</Lead> : null}
      {onAgain ? <div className="flex flex-wrap items-center gap-3 rounded-lg bg-sunken px-4 py-3 text-sm"><p className="min-w-0 flex-1 basis-56 text-ink-soft">AI answers were off when you asked this. They are on now.</p><Button variant="secondary" size="sm" onClick={onAgain}>Ask it again</Button></div> : reason ? <Lead>{reason}</Lead> : null}
      {outcome === 'FACTS_ONLY' ? (
        <>
          {/* The board already shows the figures, so here they wait behind one line. The words of the filings do not. */}
          {changes.length && figures.length ? (
            <details className="group">
              <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1 rounded-md text-sm font-semibold text-pen hover:underline sm:min-h-8 [&::-webkit-details-marker]:hidden"><ChevronRight aria-hidden className="size-4 transition-transform group-open:rotate-90" />The figures with their sources</summary>
              <div className="mt-2">{view(figures)}</div>
            </details>
          ) : null}
          {changes.length ? <>{words.length ? view(words) : figures.length ? null : <p>{answer.headline}</p>}{answer.gaps.length ? <DataGapNote gaps={answer.gaps} /> : null}</> : view(answer.sections, answer.gaps)}
        </>
      ) : <AnswerView answer={answer} citations={message.citations} disclosure={message.disclosure} outcome={outcome} plainWords={plainWords} />}
      {notes.map((n) => <p key={n} className="text-sm text-ink-soft">{n}</p>)}
      <BoardChanges changes={changes} onShow={onShow} />
      {outcome === 'FACTS_ONLY' ? <AiDisclosure text={message.disclosure} /> : null}
      <div className="-mx-2 flex flex-wrap items-center">
        <CopyButton message={message} question={question} />
        {cited.length > 0 ? <EvidenceSheet citations={cited} numbers={Object.fromEntries(numbers)} trigger={<Button variant="quiet" size="sm" className="px-2">All sources ({cited.length})</Button>} /> : null}
      </div>
      {/* The facts-only reason already says this. */}
      {reason ? null : <p className="text-[13px] text-ink-faint">{message.charged ? `Used 1 ${depth === 'deep' ? 'full report' : 'quick answer'}` : 'Did not use your allowance'}</p>}
      {offer}
      <FollowUps title="Ask next" items={answer.followUps} onPick={onFollowUp} />
    </div>
  );
}

function CopyButton({ message, question }: { message: AnswerMessage; question?: string }) {
  const [copied, setCopied] = useState(false);
  const toast = useToast();
  return (
    <Button variant="quiet" size="sm" className="px-2" onClick={async () => {
      try {
        await navigator.clipboard.writeText(answerToText(message, question));
        setCopied(true);
        setTimeout(() => setCopied(false), 2500);
      } catch { toast({ title: 'Could not copy', description: 'Your browser blocked it. Select the text and copy it instead.', tone: 'error' }); }
    }}>
      {copied ? <Check aria-hidden className="size-4" /> : <Copy aria-hidden className="size-4" />}
      <span aria-live="polite">{copied ? 'Copied' : 'Copy with sources'}</span>
    </Button>
  );
}

/** One press asks. What it costs is written under the question box. */
export function FollowUps({ title, items, onPick, headingLevel = 3 }: { title: string; items: readonly string[]; onPick: (q: string) => void; headingLevel?: 2 | 3 }) {
  const Heading = `h${headingLevel}` as const;
  if (items.length === 0) return null;
  return (
    <div>
      <Heading className="text-sm">{title}</Heading>
      <ul className="mt-2 flex flex-col items-start gap-2">
        {items.map((q) => <li key={q}><button type="button" onClick={() => onPick(q)} className="min-h-11 rounded-lg border border-rule bg-surface px-3 py-2 text-left text-sm hover:border-pen hover:bg-pen-wash sm:min-h-9">{q}</button></li>)}
      </ul>
    </div>
  );
}
