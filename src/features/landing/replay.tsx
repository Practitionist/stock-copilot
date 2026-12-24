'use client';
import { PanelRight, Play, Square } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useHydrated } from '@/components/shell/use-hydrated';
import { buttonClasses } from '@/components/ui/button';
import { arrange } from '@/features/boards/layout';
import { spanText } from '@/lib/board/describe';
import { cn } from '@/lib/utils';
import { BlockContent, Companies, Panel } from './board-view';
import type { Demo } from './data';
import { arrived, nextStep, START, type Playing } from './replay-steps';

/** Shown at first. The rest of a long board is one press away, so the page never scrolls inside itself. */
const FIRST = 2;

/**
 * The product at work: a question on the left, its board on the right. It arrives finished, so it is there at first
 * paint and without scripts. Playing it types the question and lets the board fill, once, when the visitor asks.
 */
export function Replay({ demos, ask }: { demos: readonly Demo[]; ask: ReactNode }) {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState<Playing | null>(null);
  /** Counts the replays, so a chart that comes back draws itself again. */
  const [run, setRun] = useState(0);
  const [whole, setWhole] = useState(false);
  const ready = useHydrated();
  const demo = demos[index]!;
  const { board, changes, blockFor, question } = demo;

  useEffect(() => {
    if (!playing) return;
    const { next, wait } = nextStep(playing, question.length, changes.length);
    const timer = setTimeout(() => setPlaying(next), wait);
    return () => clearTimeout(timer);
  }, [playing, question.length, changes.length]);

  const play = () => {
    setRun((n) => n + 1);
    // Someone who asked for less motion gets the finished board at once.
    setPlaying(matchMedia('(prefers-reduced-motion: reduce)').matches ? null : START);
  };
  const pick = (i: number) => { setIndex(i); setWhole(false); play(); };

  const typed = playing ? playing.typed : question.length;
  const shown = playing ? playing.shown : changes.length;
  const here = playing ? arrived(blockFor, shown) : null;
  const blocks = arrange(board.blocks);
  const visible = whole ? blocks : blocks.slice(0, FIRST);

  return (
    <div>
      <div role="group" aria-label="Choose an example question" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-3 sm:mx-0 sm:flex-wrap sm:px-0">
        {demos.map((d, i) => (
          <button key={d.id} type="button" aria-pressed={i === index} onClick={() => pick(i)}
            className={cn('min-h-11 shrink-0 rounded-md border px-3.5 text-[0.9375rem] sm:min-h-9', i === index ? 'border-pen bg-pen-wash font-semibold text-pen' : 'border-rule-strong bg-surface hover:bg-sunken')}>{d.question}</button>
        ))}
      </div>
      <section aria-label="Example: a question and its board" data-replay={playing ? 'playing' : 'still'} className="overflow-hidden flex flex-col rounded-xl border border-rule-strong bg-surface lg:grid lg:grid-cols-[20.5rem_minmax(0,1fr)] lg:grid-rows-[1fr_auto]">
        <div className="flex flex-col px-4 pt-4 pb-4 lg:border-r lg:border-rule">
          <div className="flex justify-end">
            <p className="relative max-w-[92%] rounded-lg rounded-br-sm bg-sunken px-3.5 py-2 text-[0.9375rem] leading-relaxed">
              <span className="sr-only">Question: {question}</span>
              {/* The unwritten part keeps its place, so nothing moves while it is typed. */}
              <span aria-hidden>{question.slice(0, typed)}<span className="invisible">{question.slice(typed)}</span></span>
            </p>
          </div>
          <p className="mt-3 text-sm font-semibold">What the copilot put on the board</p>
          <ul className="mt-1.5 space-y-1.5 text-sm">
            {changes.map((c, i) => <li key={c} className={cn('flex items-start gap-2', i >= shown && 'invisible')}><PanelRight aria-hidden className="mt-0.5 size-4 shrink-0 text-pen" /><span className="min-w-0 max-sm:truncate">{c}</span></li>)}
          </ul>
          {demo.notes.map((n) => <p key={n} className={cn('mt-3 text-sm text-ink-soft', shown < changes.length && 'invisible')}>{n}</p>)}
        </div>
        <div className="border-t border-rule px-4 py-4 max-lg:order-last lg:col-start-1 lg:row-start-2 lg:border-t lg:border-r">
          <p className="mb-4 text-[13px] text-ink-soft">In the app, the copilot also writes a short answer. Code checks its numbers before you see them.</p>
          {ask}
        </div>
        <div className="@container min-w-0 border-t border-rule bg-sunken p-3 sm:p-4 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:border-t-0">
          <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
            <h2 className="text-lg">{board.title}</h2>
            <Companies board={board} />
            {board.blocks.some((b) => b.type === 'chart' || b.type === 'compare') ? <span className="text-sm text-ink-soft first-letter:uppercase max-sm:hidden">{spanText(board.board.span).replace(/^the /, '')}</span> : null}
            <button type="button" disabled={!ready} onClick={playing ? () => setPlaying(null) : play} className={buttonClasses('secondary', 'sm', 'ml-auto motion-reduce:hidden')}>
              {playing ? <Square aria-hidden className="size-3.5" /> : <Play aria-hidden className="size-3.5" />}{playing ? 'Show it finished' : 'Watch it fill'}
            </button>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:gap-4 @3xl:grid-cols-2">
            {visible.map(({ block, wide }, i) => {
              const waits = here !== null && !here.has(block.id);
              return (
                <div key={`${demo.id}-${block.id}`} className={cn('grid min-w-0', wide && '@3xl:col-span-2', i > 0 && !whole && blocks.length > FIRST && 'max-sm:hidden', waits && 'rounded-lg outline outline-dashed -outline-offset-1 outline-rule-strong')}>
                  <Panel key={waits ? 'waits' : run} block={block} board={board} className={waits ? 'invisible' : run ? 'mark-first' : undefined}><BlockContent block={block} board={board} /></Panel>
                </div>
              );
            })}
          </div>
          {blocks.length > FIRST && !whole ? (
            <button type="button" onClick={() => setWhole(true)} className={buttonClasses('quiet', 'sm', 'mt-2 w-full')}>Show the whole board</button>
          ) : null}
        </div>
      </section>
      <p role="status" className="sr-only">{playing ? '' : run ? `The board for “${question}” is ready.` : ''}</p>
    </div>
  );
}
