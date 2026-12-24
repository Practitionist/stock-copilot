'use client';
import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import { AnswerView } from '@/components/data/answer-view';
import { EvidenceSheet } from '@/components/data/evidence-sheet';
import { AiDisclosure } from '@/components/data/notes';
import { Button, LinkButton } from '@/components/ui/button';
import { useToast } from '@/components/ui/toast';
import { isReframeNote } from '@/server/ai/policy/notes';
import { alignQuotes } from './facts-table';
import { FactsView } from './facts-view';
import { answerToText, sourceNumbers, type AnswerMessage } from './answer-text';

export interface AnswerProps {
  message: AnswerMessage;
  question?: string;
  /** Where "Save as thesis" goes. Null when no company was picked. */
  thesisHref: string | null;
  /** The person asked for terms to be explained. */
  plainWords: boolean;
  depth?: 'quick' | 'deep';
  onFollowUp: (question: string) => void;
}

const Lead = ({ children }: { children: string }) => <p className="border-l-2 border-pen pl-3 text-ink-soft">{children}</p>;

export function AnswerMessageView({ message: stored, question, thesisHref, plainWords, depth, onFollowUp }: AnswerProps) {
  const { outcome } = stored;
  const message = outcome === 'FACTS_ONLY' ? { ...stored, citations: alignQuotes(stored.answer, stored.citations) } : stored;
  const reframeNote = message.answer.gaps.find(isReframeNote);
  const gaps = message.answer.gaps.filter((g) => !isReframeNote(g));
  // For a facts-only answer the first gap is the reason AI did not write it, so it belongs on top.
  const reason = outcome === 'FACTS_ONLY' ? gaps[0] ?? null : null;
  const answer = { ...message.answer, gaps: reason ? gaps.slice(1) : gaps };
  const numbers = sourceNumbers(message);
  const cited = message.citations.filter((c) => numbers.has(c.id)).sort((a, b) => numbers.get(a.id)! - numbers.get(b.id)!);

  if (outcome === 'DECLINED') {
    return (
      <div className="space-y-3">
        <p className="text-lg">{answer.headline}</p>
        {answer.gaps.map((g) => <p key={g} className="text-ink-soft">{g}</p>)}
        <FollowUps title="You could ask instead" items={answer.followUps} onPick={onFollowUp} />
        <p className="text-[13px] text-ink-faint">This did not use your allowance.</p>
        <AiDisclosure text={message.disclosure} />
      </div>
    );
  }
  // Nothing was written, so there is nothing to cite, copy or disclose.
  if (outcome === 'BOARD_EDIT') return <div className="space-y-2"><p>{answer.headline}</p>{answer.gaps.map((g) => <p key={g} className="text-ink-soft">{g}</p>)}<p className="text-[13px] text-ink-faint">Did not use your allowance</p></div>;
  return (
    <div className="space-y-4">
      {reframeNote ? <Lead>{reframeNote}</Lead> : null}
      {reason ? <Lead>{reason}</Lead> : null}
      {outcome === 'FACTS_ONLY' ? <><FactsView answer={answer} citations={message.citations} numbers={numbers} plainWords={plainWords} /><AiDisclosure text={message.disclosure} /></>
        : <AnswerView answer={answer} citations={message.citations} disclosure={message.disclosure} outcome={outcome} plainWords={plainWords} />}
      <div className="flex flex-wrap items-center gap-2">
        {thesisHref ? <LinkButton href={thesisHref} variant="secondary" size="sm">Save as thesis</LinkButton> : null}
        <CopyButton message={message} question={question} />
        {cited.length > 0 ? <EvidenceSheet citations={cited} numbers={Object.fromEntries(numbers)} trigger={<Button variant="quiet" size="sm">All sources ({cited.length})</Button>} /> : null}
        {/* The facts-only reason already says this. */}
        {reason ? null : <span className="text-[13px] text-ink-faint">{message.charged ? `Used 1 ${depth === 'deep' ? 'deep memo' : 'quick answer'}` : 'Did not use your allowance'}</span>}
      </div>
      <FollowUps title="Ask next" items={answer.followUps} onPick={onFollowUp} />
    </div>
  );
}

function CopyButton({ message, question }: { message: AnswerMessage; question?: string }) {
  const [copied, setCopied] = useState(false);
  const toast = useToast();
  return (
    <Button variant="quiet" size="sm" onClick={async () => {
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

/** Puts the question in the box instead of sending it, because sending uses the allowance. */
export function FollowUps({ title, items, onPick, headingLevel = 3 }: { title: string; items: readonly string[]; onPick: (q: string) => void; headingLevel?: 2 | 3 }) {
  const Heading = `h${headingLevel}` as const;
  if (items.length === 0) return null;
  return (
    <div>
      <Heading className="text-base font-semibold">{title}</Heading>
      <ul className="mt-1 divide-y divide-rule border-y border-rule">
        {items.map((q) => <li key={q}><button type="button" onClick={() => onPick(q)} className="min-h-11 w-full py-2 text-left text-pen hover:bg-pen-wash">{q}</button></li>)}
      </ul>
    </div>
  );
}
