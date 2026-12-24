'use client';
import { ArrowUp, Square, X } from 'lucide-react';
import { useEffect, type FormEvent, type KeyboardEvent, type RefObject } from 'react';
import { CompanySearch } from '@/components/shell/company-search';
import { useEarlyInput } from '@/components/shell/use-early-input';
import { useHydrated } from '@/components/shell/use-hydrated';
import { Button, LinkButton } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { LengthNote } from '@/components/ui/length-note';
import { RadioGroup } from '@/components/ui/radio-group';
import { controlBase } from '@/components/ui/styles';
import type { AllowanceView, InstrumentRef } from '@/contracts';
import { cn } from '@/lib/utils';
import { canAfford, costText, exhaustedText, type Depth } from './allowance';

export const MAX_COMPANIES = 5;
export const MAX_QUESTION = 2000;

export interface ComposerProps {
  /** Small, for a conversation that has started. */
  compact: boolean;
  question: string;
  onQuestion: (q: string) => void;
  companies: InstrumentRef[];
  onCompanies: (c: InstrumentRef[]) => void;
  depth: Depth;
  onDepth: (d: Depth) => void;
  usePortfolio: boolean;
  onUsePortfolio: (v: boolean) => void;
  hasPortfolio: boolean;
  allowance: AllowanceView | null;
  /** Null when AI will write the answer. Otherwise nothing is charged and the depth does not matter. */
  factsOnly: boolean;
  running: boolean;
  onAsk: () => void;
  onStop: () => void;
  inputRef: RefObject<HTMLTextAreaElement | null>;
}

export function Composer(p: ComposerProps) {
  const blocked = !p.factsOnly && p.allowance !== null && !canAfford(p.allowance, p.depth);
  // Sent by the browser itself, a question would end up in the address.
  const hydrated = useHydrated();
  const early = useEarlyInput();
  const ready = hydrated && p.question.trim().length >= 3 && p.question.trim().length <= MAX_QUESTION && !blocked && !p.running;
  const submit = (e: FormEvent) => { e.preventDefault(); if (ready) p.onAsk(); };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter also confirms a word in Hindi and other input methods, which must not send the question.
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    if (ready) p.onAsk();
  };
  const { inputRef, question, compact } = p;
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight + 2, compact ? 160 : 320)}px`;
  }, [question, compact, inputRef]);

  const add = (i: InstrumentRef) => { if (!p.companies.some((c) => c.id === i.id)) p.onCompanies([...p.companies, i].slice(0, MAX_COMPANIES)); };
  const companies = (
    <div className="flex flex-wrap items-center gap-2">
      {p.companies.map((c) => (
        <span key={c.id} className="inline-flex min-h-9 max-w-full items-center rounded-md border border-pen bg-pen-wash pl-3 text-sm">
          <span className="truncate">{c.name}</span>
          <button type="button" aria-label={`Remove ${c.name}`} onClick={() => p.onCompanies(p.companies.filter((x) => x.id !== c.id))} className="relative inline-flex size-9 shrink-0 items-center justify-center after:absolute after:-inset-1 hover:text-pen"><X aria-hidden className="size-4" /></button>
        </span>
      ))}
      {/* A new key empties the search box after each pick. */}
      {p.companies.length < MAX_COMPANIES ? <CompanySearch key={p.companies.length} className="w-full sm:w-72" label={p.companies.length ? 'Add another company' : 'Company to ask about'} placeholder={p.companies.length ? 'Add another company' : 'Which company?'} onSelect={add} /> : null}
    </div>
  );
  const choices = (
    <>
      {p.factsOnly || !p.allowance ? null : (
        <RadioGroup
          name="depth" legend={<span className={compact ? 'text-sm' : 'sr-only'}>Kind of answer</span>} orientation={compact ? 'vertical' : 'horizontal'} value={p.depth} onValueChange={(v) => p.onDepth(v === 'deep' ? 'deep' : 'quick')}
          options={[
            { value: 'quick', label: 'Quick answer', description: `Under a minute. ${costText(p.allowance, 'quick')}.` },
            { value: 'deep', label: 'Deep memo', description: `Reads more documents, takes a few minutes. ${costText(p.allowance, 'deep')}.` },
          ]}
        />
      )}
      {p.hasPortfolio && !p.factsOnly ? <Checkbox label="Use my portfolio for this question" description="Shares company names and their weights with the AI, not quantities or amounts." checked={p.usePortfolio} onChange={(e) => p.onUsePortfolio(e.target.checked)} /> : null}
    </>
  );
  const button = p.running
    ? <Button variant="secondary" size={compact ? 'md' : 'lg'} onClick={p.onStop}><Square aria-hidden className="size-4" />Stop</Button>
    : <Button type="submit" size={compact ? 'md' : 'lg'} disabled={!ready}>{compact ? <><ArrowUp aria-hidden className="size-4" /><span>Ask</span></> : 'Ask'}</Button>;
  const summary = [p.factsOnly || !p.allowance ? null : `${p.depth === 'deep' ? 'Deep memo' : 'Quick answer'}: ${costText(p.allowance, p.depth).toLowerCase()}`, p.companies.length ? p.companies.map((c) => c.symbol).join(', ') : 'No company picked', p.usePortfolio && !p.factsOnly ? 'with my portfolio' : null].filter(Boolean).join(' · ');

  return (
    <form ref={early} onSubmit={submit} className={compact ? 'space-y-1' : 'space-y-4'}>
      {compact ? null : companies}
      <div className={cn(compact && 'flex items-end gap-2')}>
        <label htmlFor="question" className="sr-only">Your question</label>
        <textarea
          id="question" name="question" data-enter-sends ref={p.inputRef} rows={compact ? 1 : 3} aria-invalid={p.question.trim().length > MAX_QUESTION || undefined} enterKeyHint="send" value={p.question} onChange={(e) => p.onQuestion(e.target.value)} onKeyDown={onKeyDown}
          placeholder={compact ? 'Ask a follow-up' : p.companies[0] ? `What do you want to know about ${p.companies[0].name}?` : 'What do you want to know?'}
          aria-describedby={compact ? undefined : 'question-hint'} className={cn(controlBase, 'block resize-none overflow-y-auto', compact ? 'min-h-11 flex-1 px-3 py-2' : 'min-h-28 px-4 py-3 text-lg')}
        />
        {compact ? button : null}
      </div>
      <LengthNote length={p.question.trim().length} max={MAX_QUESTION} then="to send it" />
      {compact ? (
        <details className="group text-sm">
          <summary className="min-h-11 cursor-pointer truncate py-3 text-ink-soft sm:min-h-8 sm:py-1.5">{summary}<span className="text-pen group-open:hidden"> · Change</span></summary>
          <div className="space-y-3 pb-2">{companies}{choices}</div>
        </details>
      ) : (
        <>
          {choices}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">{button}<p id="question-hint" className="hidden text-sm text-ink-faint sm:block">Enter sends. Shift and Enter adds a line.</p></div>
        </>
      )}
      {blocked && p.allowance ? (
        <div role="status" className="flex flex-wrap items-center gap-3 border-l-2 border-warn pl-3">
          <p className="min-w-0 flex-1 basis-64">{exhaustedText(p.allowance, p.depth)}</p>
          <LinkButton href="/billing" variant="secondary" size="sm">See plans and top-ups</LinkButton>
        </div>
      ) : null}
    </form>
  );
}
