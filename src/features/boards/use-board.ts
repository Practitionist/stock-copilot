'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { BoardOperationInput, ResolvedBoard } from '@/contracts';
import { errorText, request, RequestError } from '@/features/copilot/http';
import { marksBetween, preview, type Mark } from './changes';

/** Something went wrong, in plain words, with a way on when there is one. */
export interface BoardNotice { text: string; again?: { label: string; what: Again } }
interface Pending { key: string; operations: BoardOperationInput[] }
type Again = { do: 'change'; item: Pending } | { do: 'step'; direction: 'undo' | 'redo' } | { do: 'load'; boardId: string };
const MARK_MS = 6000;
const url = (id: string, rest = '') => `/api/boards/${encodeURIComponent(id)}${rest}`;

export interface BoardControl {
  /** What to draw: the saved board with changes still on their way. */
  board: ResolvedBoard | null;
  busy: boolean;
  marks: Readonly<Record<string, Mark>>;
  notice: BoardNotice | null;
  dismiss: () => void;
  /** Does again what the notice is about. */
  retry: () => void;
  /** Grows with every new version put on screen, for "changed while you looked away". */
  shown: number;
  change: (operations: BoardOperationInput[]) => Promise<boolean>;
  step: (direction: 'undo' | 'redo') => Promise<boolean>;
  /** The copilot reported a version. Loads it unless it is on screen. */
  follow: (boardId: string, version: number) => void;
  /** For a conversation without a board. */
  create: (input: { conversationId: string; companyIds: string[]; operations: BoardOperationInput[] }) => Promise<boolean>;
}

/**
 * The board of a conversation. Requests go one after another, so each names the version the one before it made. Changes
 * that need no new figures show at once; the server's answer always wins.
 */
export function useBoard(initial: ResolvedBoard | null): BoardControl {
  const saved = useRef(initial);
  const pending = useRef<Pending[]>([]);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const wanted = useRef(initial?.version ?? 0);
  const [board, setBoard] = useState(initial);
  const [waiting, setWaiting] = useState(0);
  const [marks, setMarks] = useState<Record<string, Mark>>({});
  const [notice, setNotice] = useState<BoardNotice | null>(null);
  const [shown, setShown] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const draw = useCallback(() => { const b = saved.current; setBoard(b && pending.current.reduce((x, p) => preview(x, p.operations), b)); }, []);
  const arrive = useCallback((next: ResolvedBoard) => {
    const fresh = marksBetween(saved.current, next);
    if (saved.current?.version !== next.version) setShown((n) => n + 1);
    saved.current = next;
    wanted.current = next.version;
    draw();
    if (!Object.keys(fresh).length) return;
    setMarks(fresh);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setMarks({}), MARK_MS);
  }, [draw]);
  const inTurn = useCallback(<T,>(work: () => Promise<T>): Promise<T> => {
    setWaiting((n) => n + 1);
    const mine = queue.current.then(work).finally(() => setWaiting((n) => n - 1));
    queue.current = mine.catch(() => undefined);
    return mine;
  }, []);

  /** After a refusal: the newest board, and what to say. */
  const recover = useCallback(async (error: unknown, what: Again) => {
    const conflict = error instanceof RequestError && error.code === 'CONFLICT';
    if (conflict && saved.current) await request<ResolvedBoard>(url(saved.current.id)).then(arrive).catch(() => undefined);
    const nothing = conflict && /^There is nothing/.test(error.message);
    setNotice(nothing ? { text: error.message }
      : conflict ? { text: 'This board was changed somewhere else, so we loaded the newest version. Your last change was not made.', again: { label: 'Make it again', what } }
      : error instanceof RequestError && error.status > 0 && error.status < 500 ? { text: error.message }
      : { text: `Your change is not saved. ${errorText(error)}`, again: { label: 'Try again', what } });
  }, [arrive]);

  const send = useCallback((item: Pending): Promise<boolean> => {
    pending.current.push(item);
    setNotice(null);
    draw();
    return inTurn(async () => {
      const from = saved.current;
      const done = () => { pending.current = pending.current.filter((p) => p !== item); };
      if (!from) { done(); return false; }
      try {
        const next = await request<ResolvedBoard>(url(from.id, '/operations'), { body: { expectedVersion: from.version, idempotencyKey: item.key, operations: item.operations } });
        done();
        arrive(next);
        return true;
      } catch (error) {
        done();
        // After a lost reply the change may have been made, so the repeat carries the same key and counts once.
        const lost = error instanceof RequestError && (error.status === 0 || error.status >= 500);
        await recover(error, { do: 'change', item: { ...item, key: lost ? item.key : crypto.randomUUID() } });
        draw();
        return false;
      }
    });
  }, [arrive, draw, inTurn, recover]);
  const change = useCallback((operations: BoardOperationInput[]) => send({ key: crypto.randomUUID(), operations }), [send]);

  const step = useCallback((direction: 'undo' | 'redo'): Promise<boolean> => {
    setNotice(null);
    return inTurn(async () => {
      const from = saved.current;
      if (!from) return false;
      try { arrive(await request<ResolvedBoard>(url(from.id, `/${direction}`), { body: { expectedVersion: from.version } })); return true; } catch (error) {
        await recover(error, { do: 'step', direction });
        return false;
      }
    });
  }, [arrive, inTurn, recover]);

  const load = useCallback((boardId: string) => {
    void inTurn(async () => {
      if (saved.current?.id === boardId && saved.current.version === wanted.current) return;
      try { arrive(await request<ResolvedBoard>(url(boardId))); setNotice(null); } catch (error) {
        const gone = error instanceof RequestError && error.status === 404;
        setNotice({ text: gone ? 'This board was deleted.' : `The newest version of the board did not load. ${errorText(error)}`, ...(gone ? {} : { again: { label: 'Load it', what: { do: 'load' as const, boardId } } }) });
      }
    });
  }, [arrive, inTurn]);
  const follow = useCallback((boardId: string, version: number) => {
    if (saved.current?.id === boardId && saved.current.version === version) return;
    wanted.current = version;
    load(boardId);
  }, [load]);

  const create = useCallback<BoardControl['create']>(({ conversationId, companyIds, operations }) => {
    setNotice(null);
    return inTurn(async () => {
      try {
        const made = saved.current ?? await request<ResolvedBoard>('/api/boards', { body: { conversationId, companyIds } });
        saved.current = made;
        arrive(await request<ResolvedBoard>(url(made.id, '/operations'), { body: { expectedVersion: made.version, operations } }));
        return true;
      } catch (error) {
        const existing = error instanceof RequestError && error.code === 'CONFLICT' ? (error.details as { boardId?: string } | undefined)?.boardId : undefined;
        if (existing) { follow(existing, -1); return false; }
        setNotice({ text: errorText(error) });
        draw();
        return false;
      }
    });
  }, [arrive, draw, follow, inTurn]);

  const retry = useCallback(() => {
    const what = notice?.again?.what;
    if (what?.do === 'change') void send(what.item);
    if (what?.do === 'step') void step(what.direction);
    if (what?.do === 'load') load(what.boardId);
  }, [notice, send, step, load]);

  return { board, busy: waiting > 0, marks, notice, dismiss: useCallback(() => setNotice(null), []), retry, shown, change, step, follow, create };
}
