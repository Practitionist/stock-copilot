'use client';
import { ArrowUp, BookOpen, Paperclip, Square, X } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useEffect, useId, useState, type FormEvent, type KeyboardEvent, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { useEarlyInput } from '@/components/shell/use-early-input';
import { useHydrated } from '@/components/shell/use-hydrated';
import { LinkButton } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog } from '@/components/ui/dialog';
import { LengthNote } from '@/components/ui/length-note';
import { iconButton } from '@/components/ui/styles';
import type { AllowanceView, InstrumentRef } from '@/contracts';
import { shortName } from '@/features/company/name';
import type { UploadConfig } from '@/features/documents/send';
import { cn } from '@/lib/utils';
import { canAfford, costText, exhaustedText, type Depth } from './allowance';
import { OptionList, useOptions, type Option } from './composer-popup';
import { GuidePicker, type Guide } from './guide-picker';
import { actionsFor, compareStart, replaceToken, SCREEN_EXAMPLE, SCREEN_START, tokenAt } from './composer-tokens';

const UploadForm = dynamic(() => import('@/features/documents/documents').then((m) => m.UploadForm));
export const MAX_COMPANIES = 5;
export const MAX_QUESTION = 2000;

export interface ComposerProps {
  /** `start` is the large box of the first screen. `thread` sits under a conversation. */
  size: 'start' | 'thread';
  question: string;
  onQuestion: (q: string) => void;
  /** Picked for the next question. */
  companies: InstrumentRef[];
  onCompanies: (c: InstrumentRef[]) => void;
  /** Already on the board, so every question is about them unless it names another. */
  onBoard: readonly { id: string; short: string }[];
  depth: Depth;
  onDepth: (d: Depth) => void;
  usePortfolio: boolean;
  onUsePortfolio: (v: boolean) => void;
  hasPortfolio: boolean;
  allowance: AllowanceView | null;
  /** No AI will write, so nothing is charged and the depth does not matter. */
  factsOnly: boolean;
  /** Companies with figures from this person's own report. */
  ownFigures: readonly string[];
  /** Null when documents cannot be uploaded on this site. */
  uploads: UploadConfig | null;
  /** Live guides. Empty when there are none, or when no AI will write. */
  guides: readonly Guide[];
  /** The one this question goes with. It stays until the person takes it away. */
  guide: Guide | null;
  onGuide: (slug: string | null) => void;
  /** Null when there is nothing to undo. */
  onUndo: (() => void) | null;
  running: boolean;
  onAsk: () => void;
  onStop: () => void;
  inputRef: RefObject<HTMLTextAreaElement | null>;
}

export function Composer(p: ComposerProps) {
  const { inputRef, question } = p;
  const large = p.size === 'start';
  const listId = useId();
  const early = useEarlyInput();
  const [caret, setCaret] = useState(0);
  const [closed, setClosed] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const [uploading, setUploading] = useState(false);
  const blocked = !p.factsOnly && p.allowance !== null && !canAfford(p.allowance, p.depth);
  // Sent by the browser itself, a question would end up in the address.
  const hydrated = useHydrated();
  const length = question.trim().length;
  const ready = hydrated && length >= 3 && length <= MAX_QUESTION && !blocked && !p.running;

  const typed = tokenAt(question, caret);
  // Escape closes the list for this word only.
  const token = typed && closed !== `${typed.kind}${typed.from}` ? typed : null;
  const { options, status } = useOptions(token, token?.kind === 'action' ? actionsFor(token.query, { report: !p.factsOnly && p.allowance !== null, undo: p.onUndo !== null }) : [], p.ownFigures);
  const at = Math.min(active, options.length - 1);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, large ? 320 : 180)}px`;
  }, [question, large, inputRef]);

  /** Puts text in the box with the cursor, or a selection, where the person goes on typing. */
  const write = (text: string, from: number, to = from) => {
    // At once and not a frame later: a letter typed in between would end up behind the cursor.
    flushSync(() => { p.onQuestion(text); setCaret(to); setActive(0); });
    inputRef.current?.focus();
    inputRef.current?.setSelectionRange(from, to);
  };
  const pick = (o: Option) => {
    if (!token) return;
    if ('company' in o) {
      const { company } = o;
      if (![...p.companies, ...p.onBoard].some((c) => c.id === company.id)) p.onCompanies([...p.companies, company].slice(0, MAX_COMPANIES));
      const next = replaceToken(question, token, shortName(company));
      return write(next.text, next.caret);
    }
    if (o.action === 'undo') { write('', 0); return p.onUndo?.(); }
    if (o.action === 'screen') return write(`${SCREEN_START}${SCREEN_EXAMPLE}?`, SCREEN_START.length, SCREEN_START.length + SCREEN_EXAMPLE.length);
    const names = [...p.onBoard.map((c) => c.short), ...p.companies.map(shortName)];
    if (o.action === 'report') p.onDepth('deep');
    const text = o.action === 'report' ? `Write a full report on ${names[0] ?? '@'}` : compareStart(p.onBoard.length > 0, names);
    write(text, text.length);
  };

  const submit = (e: FormEvent) => { e.preventDefault(); if (ready) p.onAsk(); };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter also confirms a word in Hindi and other input methods, which must not send the question.
    if (e.nativeEvent.isComposing) return;
    if (token && options.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); return setActive((at + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length); }
      if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') { e.preventDefault(); return pick(options[at]); }
    }
    if (token && e.key === 'Escape') { e.preventDefault(); return setClosed(`${token.kind}${token.from}`); }
    if (e.key !== 'Enter' || e.shiftKey) return;
    e.preventDefault();
    if (ready) p.onAsk();
  };
  const readCaret = () => { const el = inputRef.current; if (el) setCaret(el.selectionStart); };
  const chip = 'inline-flex min-h-7 max-w-full items-center rounded-md bg-sunken text-[13px] text-ink-soft';
  const describe = `${listId}-hint`;

  return (
    <form ref={early} onSubmit={submit} className="relative">
      {token ? <OptionList id={listId} label={token.kind === 'company' ? 'Companies' : 'Actions'} options={options} status={status} active={at} above={!large} onHover={setActive} onPick={pick} /> : null}
      <div className={cn('rounded-xl border border-rule-strong bg-surface transition-colors focus-within:border-pen focus-within:outline-1 focus-within:outline-pen', large ? 'p-3 sm:p-4' : 'p-2.5')}>
        {p.onBoard.length || p.companies.length || p.guide ? (
          <ul aria-label="What the question is about" className="mb-1.5 flex flex-wrap gap-1.5">
            {p.onBoard.map((c) => <li key={c.id} className={cn(chip, 'px-2')}>{c.short}</li>)}
            {p.companies.map((c) => (
              <li key={c.id} className={cn(chip, 'bg-pen-wash pl-2 text-ink')}>
                <span className="truncate">{shortName(c)}</span>
                <button type="button" aria-label={`Remove ${shortName(c)}`} onClick={() => p.onCompanies(p.companies.filter((x) => x.id !== c.id))} className="relative inline-flex size-7 shrink-0 items-center justify-center rounded-md after:absolute after:-inset-1.5 hover:text-pen"><X aria-hidden className="size-3.5" /></button>
              </li>
            ))}
            {p.guide ? (
              <li className={cn(chip, 'bg-pen-wash pl-2 text-ink')}>
                <BookOpen aria-hidden className="mr-1 size-3.5 shrink-0 text-pen" /><span className="truncate">Guide: {p.guide.title}</span>
                <button type="button" aria-label={`Stop using the guide ${p.guide.title}`} onClick={() => p.onGuide(null)} className="relative inline-flex size-7 shrink-0 items-center justify-center rounded-md after:absolute after:-inset-1.5 hover:text-pen"><X aria-hidden className="size-3.5" /></button>
              </li>
            ) : null}
          </ul>
        ) : null}
        <label htmlFor="question" className="sr-only">Your question</label>
        <textarea
          id="question" name="question" data-enter-sends ref={inputRef} rows={large ? 2 : 1} aria-invalid={length > MAX_QUESTION || undefined} enterKeyHint="send" value={question}
          onChange={(e) => { p.onQuestion(e.target.value); setCaret(e.target.selectionStart); setActive(0); if (!e.target.value) setClosed(null); }} onKeyDown={onKeyDown} onSelect={readCaret}
          aria-autocomplete="list" aria-controls={token && options.length ? listId : undefined} aria-activedescendant={token && options.length ? `${listId}-${at}` : undefined} aria-describedby={describe}
          placeholder={large ? 'What do you want to know?' : 'Ask, or change the board'}
          className={cn('block w-full resize-none overflow-y-auto bg-transparent px-1 outline-none placeholder:text-ink-faint', large ? 'min-h-16 text-lg sm:text-xl' : 'min-h-7 text-base')}
        />
        <div className="mt-2 flex flex-wrap items-center gap-1 sm:gap-1.5">
          {p.uploads ? <button type="button" onClick={() => setUploading(true)} aria-label="Upload a report" title="Upload a report" className={cn(iconButton, '-ml-1')}><Paperclip aria-hidden className="size-4.5" /></button> : null}
          {p.factsOnly || !p.allowance ? null : (
            <fieldset className="inline-flex rounded-md bg-sunken p-0.5 text-sm">
              <legend className="sr-only">Kind of answer</legend>
              {([['quick', 'Quick answer'], ['deep', 'Full report']] as const).map(([value, label]) => (
                <label key={value} className="relative inline-flex min-h-10 cursor-pointer items-center rounded-[0.5rem] px-2.5 whitespace-nowrap text-ink-soft has-checked:bg-surface has-checked:font-semibold has-checked:text-ink has-checked:shadow-[0_0_0_1px_var(--rule)] has-focus-visible:outline-2 has-focus-visible:outline-pen sm:min-h-7">
                  <input type="radio" name="depth" value={value} checked={p.depth === value} onChange={() => p.onDepth(value)} className="absolute inset-0 cursor-pointer opacity-0" />{label}
                </label>
              ))}
            </fieldset>
          )}
          {p.guides.length ? <GuidePicker guides={p.guides} guide={p.guide} onGuide={p.onGuide} /> : null}
          {p.running
            ? <button type="button" onClick={p.onStop} aria-label="Stop" title="Stop" className="ml-auto inline-flex size-11 shrink-0 items-center justify-center rounded-lg border border-rule-strong hover:bg-sunken sm:size-9"><Square aria-hidden className="size-3.5 fill-current" /></button>
            : <button type="submit" disabled={!ready} aria-label="Ask" title="Ask" className="ml-auto inline-flex size-11 shrink-0 items-center justify-center rounded-lg bg-pen text-on-pen hover:bg-pen-hover disabled:bg-sunken disabled:text-ink-faint sm:size-9"><ArrowUp aria-hidden className="size-5" /></button>}
        </div>
      </div>
      <LengthNote length={length} max={MAX_QUESTION} then="to send it" />
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-1 text-[13px] text-ink-faint">
        <p id={describe}><kbd className="font-sans font-semibold text-ink-soft">@</kbd> names a company, <kbd className="font-sans font-semibold text-ink-soft">/</kbd> shows actions</p>
        {p.factsOnly || !p.allowance || blocked ? null : <p>{costText(p.allowance, p.depth)}</p>}
      </div>
      {p.hasPortfolio && !p.factsOnly ? <Checkbox className="mt-1 px-1 text-sm" label="Use my portfolio for this question" description={large ? 'Shares company names and their weights with the AI, not quantities or amounts.' : undefined} checked={p.usePortfolio} onChange={(e) => p.onUsePortfolio(e.target.checked)} /> : null}
      {blocked && p.allowance ? (
        <div role="status" className="mt-2 flex flex-wrap items-center gap-3 rounded-lg bg-warn-wash px-3 py-2 text-sm">
          <p className="min-w-0 flex-1 basis-56">{exhaustedText(p.allowance, p.depth)}</p>
          <LinkButton href="/billing" variant="secondary" size="sm">See plans and top-ups</LinkButton>
        </div>
      ) : null}
      {p.uploads && uploading ? <Dialog open onOpenChange={setUploading} title="Upload a report" description="Only you can see it. When it has been read you can ask about it here."><UploadForm company={p.companies[0] ?? null} config={p.uploads} inDialog /></Dialog> : null}
    </form>
  );
}
