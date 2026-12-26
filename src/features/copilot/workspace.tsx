'use client';
import { PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen, SquarePen } from 'lucide-react';
import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { iconButton } from '@/components/ui/styles';
import { cn } from '@/lib/utils';
import { SPLIT, clampSplit, SPLIT_COOKIE, splitForKey, writeSplit, type Split } from './split';

export type Side = 'chat' | 'board';
const COLUMNS = {
  /** Nothing on the board yet: the chat gets the room. */
  empty: 'lg:grid-cols-[minmax(0,2fr)_auto_minmax(0,1fr)]',
  both: 'lg:grid-cols-[minmax(20rem,var(--chat))_auto_minmax(0,1fr)]',
  chat: 'lg:grid-cols-[3rem_minmax(0,1fr)]',
  board: 'lg:grid-cols-[minmax(0,1fr)_3rem]',
} as const;
/** A plain link on purpose: a full load clears the state of this conversation. */
const NEW_QUESTION = '/ask';

export interface WorkspaceProps {
  title: string;
  split: Split;
  onSplit: (split: Split) => void;
  /** The side shown on a phone, where there is room for one. */
  side: Side;
  onSide: (side: Side) => void;
  /** There is no board yet, and none is about to be drawn. */
  empty?: boolean;
  /** The board changed while it was out of sight. */
  boardChanged: boolean;
  /** Height of the on-screen keyboard. */
  keyboard: number;
  chat: ReactNode;
  composer: ReactNode;
  /** Gets the button that hides the board, for its own bar. */
  board: (corner: ReactNode) => ReactNode;
}

/** Chat on the left, board on the right. Both can be hidden, and the line between them moves. Phones show one at a time. */
export function Workspace({ title, split, onSplit, side, onSide, empty = false, boardChanged, keyboard, chat, composer, board }: WorkspaceProps) {
  const root = useRef<HTMLDivElement>(null);
  const set = (next: Split) => {
    document.cookie = `${SPLIT_COOKIE}=${writeSplit(next)}; path=/ask; max-age=31536000; samesite=lax`;
    onSplit(next);
  };
  const hide = (hidden: Split['hidden'], focus: string) => { set({ ...split, hidden }); requestAnimationFrame(() => document.getElementById(focus)?.focus()); };
  const dot = <><span aria-hidden className="size-2 rounded-full bg-pen" /><span className="sr-only">, changed</span></>;
  const onTabKey = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const next = side === 'chat' ? 'board' : 'chat';
    onSide(next);
    document.getElementById(`tab-${next}`)?.focus();
  };
  const tab = (value: Side, label: string) => (
    <button type="button" role="tab" id={`tab-${value}`} aria-selected={side === value} aria-controls={`side-${value}`} tabIndex={side === value ? 0 : -1} onClick={() => onSide(value)} onKeyDown={onTabKey}
      className={cn('inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 border-b-2 border-transparent font-semibold text-ink-soft', side === value && 'border-pen text-ink')}>{label}{value === 'board' && boardChanged ? dot : null}</button>
  );
  return (
    <div ref={root} data-workspace="conversation" className={cn('flex h-[calc(100dvh-var(--bar))] flex-col lg:grid lg:h-dvh lg:grid-rows-[auto_minmax(0,1fr)] short:h-auto short:min-h-dvh', COLUMNS[split.hidden ?? (empty ? 'empty' : 'both')])}
      style={{ '--chat': `${split.chat}%`, '--bar': keyboard ? `${keyboard}px` : 'calc(3.5rem + env(safe-area-inset-bottom))' } as CSSProperties}>
      <div className={cn('flex min-h-12 items-center gap-1 pr-2 pl-4 lg:min-h-14 lg:border-b lg:border-rule', split.hidden === 'chat' && 'lg:hidden')}>
        <h1 className="min-w-0 flex-1 truncate text-base outline-none" title={title}>{title}</h1>
        <a href={NEW_QUESTION} aria-label="New question" title="New question" className={iconButton}><SquarePen aria-hidden className="size-4.5" /></a>
        {split.hidden ? null : <button type="button" onClick={() => hide('chat', 'show-chat')} aria-label="Hide the chat" title="Hide the chat" className={cn(iconButton, 'hidden lg:inline-flex')}><PanelLeftClose aria-hidden className="size-4.5" /></button>}
      </div>
      <div role="tablist" aria-label="Show" className="flex border-b border-rule lg:hidden">{tab('chat', 'Chat')}{tab('board', 'Board')}</div>
      {split.hidden === 'chat' ? (
        <div className="hidden border-r border-rule pt-2 lg:row-span-2 lg:flex lg:flex-col lg:items-center">
          <h1 className="sr-only">{title}</h1>
          <button type="button" id="show-chat" onClick={() => hide(null, 'question')} aria-label="Show the chat" title="Show the chat" className={iconButton}><PanelLeftOpen aria-hidden className="size-4.5" /></button>
        </div>
      ) : null}
      <section id="side-chat" aria-label="Chat" className={cn('flex min-h-0 flex-1 flex-col lg:col-start-1 lg:row-start-2', side !== 'chat' && 'max-lg:hidden', split.hidden === 'chat' && 'lg:hidden')}>
        <div tabIndex={-1} data-chat-scroll className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain outline-none short:overflow-visible">{chat}</div>
        <div className="mx-auto w-full max-w-2xl px-3 pt-1 pb-2 sm:px-4 sm:pb-3">{composer}</div>
      </section>
      {split.hidden ? null : empty ? <div aria-hidden className="hidden w-px bg-rule lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:block" /> : <Divider root={root} chat={split.chat} onChat={(n) => set({ ...split, chat: n })} />}
      <section id="side-board" aria-label="Board" className={cn('flex min-h-0 min-w-0 flex-1 flex-col lg:row-span-2 lg:row-start-1', split.hidden === 'chat' ? 'lg:col-start-2' : 'lg:col-start-3', side !== 'board' && 'max-lg:hidden', split.hidden === 'board' && 'lg:hidden')}>
        {board(split.hidden === 'chat' ? null : <button type="button" onClick={() => hide('board', 'show-board')} aria-label="Hide the board" title="Hide the board" className={cn(iconButton, 'hidden lg:inline-flex')}><PanelRightClose aria-hidden className="size-4.5" /></button>)}
      </section>
      {split.hidden === 'board' ? (
        <div className="hidden border-l border-rule pt-2 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:flex lg:flex-col lg:items-center lg:gap-1">
          <button type="button" id="show-board" onClick={() => hide(null, 'side-board')} aria-label="Show the board" title="Show the board" className={iconButton}><PanelRightOpen aria-hidden className="size-4.5" /></button>
          {boardChanged ? <span>{dot}</span> : null}
        </div>
      ) : null}
    </div>
  );
}

/** Drag it, or use the arrow keys, Home and End. */
function Divider({ root, chat, onChat }: { root: React.RefObject<HTMLDivElement | null>; chat: number; onChat: (n: number) => void }) {
  const [now, setNow] = useState<number | null>(null);
  const at = (e: PointerEvent) => { const r = root.current!.getBoundingClientRect(); return clampSplit(((e.clientX - r.left) / r.width) * 100); };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const next = at(e);
    setNow(next);
    // Straight to the page: drawing every chart again for each pixel would lag behind the hand.
    root.current?.style.setProperty('--chat', `${next}%`);
  };
  return (
    <div
      role="separator" tabIndex={0} aria-orientation="vertical" aria-label="Width of the chat" aria-controls="side-chat" aria-valuemin={SPLIT.least} aria-valuemax={SPLIT.most} aria-valuenow={Math.round(now ?? chat)} aria-valuetext={`Chat takes ${Math.round(now ?? chat)}% of the width`}
      onKeyDown={(e) => { const next = splitForKey(e.key, chat); if (next !== null) { e.preventDefault(); onChat(next); } }}
      onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); e.currentTarget.focus(); }} onPointerMove={onPointerMove}
      onPointerUp={(e) => { if (now !== null) { onChat(at(e)); setNow(null); } }}
      onDoubleClick={() => onChat(SPLIT.start)}
      className="relative z-10 hidden w-px cursor-col-resize touch-none bg-rule outline-offset-0 after:absolute after:inset-y-0 after:-inset-x-1.5 hover:bg-pen focus-visible:bg-pen lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:block"
    />
  );
}
