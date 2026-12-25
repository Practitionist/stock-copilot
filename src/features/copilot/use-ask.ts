'use client';
import { useCallback, useEffect, useReducer, useRef } from 'react';
import type { AskRequest, CopilotEvent, MessageContent } from '@/contracts';
import { reduceAsk, type AskInput, type ThreadItem } from './ask-state';
import { forgetQuestion, rememberQuestion } from './pending-question';
import { OFFLINE, readError, request, RequestError } from './http';
import { readEvents } from './stream';

const RETRY_WAIT_MS = [1000, 3000, 6000];
const wait = (ms: number, signal: AbortSignal) => new Promise<void>((resolve) => { const t = setTimeout(resolve, ms); signal.addEventListener('abort', () => { clearTimeout(t); resolve(); }, { once: true }); });

/** Sends questions and follows their progress. A dropped connection asks again with the same key, which the server answers from the first run. */
export function useAsk(initial: { items: ThreadItem[]; conversationId: string | null }, onDone: (event: Extract<CopilotEvent, { type: 'done' }>) => void) {
  const [state, dispatch] = useReducer(reduceAsk, { ...initial, running: null, failed: null });
  const live = useRef<{ controller: AbortController; key: string; runId: string | null; stopped: boolean } | null>(null);
  const conversation = useRef(initial.conversationId);
  const done = useRef(onDone);
  useEffect(() => { done.current = onDone; });
  useEffect(() => () => live.current?.controller.abort(), []);

  /**
   * The work goes on when the page closes, so stopping means telling the server. Its reply is the stopped note, or the
   * whole answer when that was finished first, and only the server knows whether anything was charged.
   */
  const cancel = useCallback(async (key: string, runId: string) => {
    for (let attempt = 0; ; attempt += 1) {
      try {
        const run = await request<{ message: MessageContent | null }>(`/api/runs/${encodeURIComponent(runId)}`, { method: 'DELETE' });
        if (!run.message) return;
        dispatch({ type: 'settled', key, runId, message: run.message });
        done.current({ type: 'done', runId, message: run.message });
        return;
      } catch {
        if (attempt < 2) { await new Promise((r) => setTimeout(r, 1000 * (attempt + 1))); continue; }
        dispatch({ type: 'settled', key, runId, message: { type: 'error', charged: false, message: 'We could not reach the site to stop this answer, so it may still finish and use your allowance. Reload the page to see it.' } });
        return;
      }
    }
  }, []);

  const ask = useCallback(async (input: AskInput, guide?: string) => {
    if (live.current && !live.current.stopped) return;
    const key = crypto.randomUUID();
    const isNew = conversation.current === null;
    const conversationId = (conversation.current ??= crypto.randomUUID());
    const controller = new AbortController();
    const { signal } = controller;
    const mine = { controller, key, runId: null as string | null, stopped: false };
    live.current = mine;
    if (isNew) rememberQuestion(conversationId, input.question);
    dispatch({ type: 'ask', input, key, conversationId, guide });
    const body = JSON.stringify({ ...input, idempotencyKey: key, ...(isNew ? { newConversationId: conversationId } : { conversationId }) } satisfies AskRequest);
    // A new conversation that the server never stored must not be asked for by the next question.
    let stored = !isNew;
    try {
      for (let attempt = 0; ; attempt += 1) {
        try {
          // keepalive: a refresh right after asking must not cut the question off on its way.
          const res = await fetch('/api/copilot', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json', accept: 'text/event-stream' }, body, signal });
          if (!res.ok || !res.body) throw await readError(res);
          const finished = await readEvents(res.body, (event) => {
            if (signal.aborted) return;
            if (event.type === 'started') {
              mine.runId = event.runId;
              stored = true;
              forgetQuestion(conversationId);
              // Stopped before the run had an id: now it can be named.
              if (mine.stopped) { void cancel(key, event.runId); controller.abort(); return; }
            }
            if (mine.stopped) return;
            dispatch({ type: 'event', event, key });
            if (event.type === 'done') done.current(event);
          });
          if (finished || signal.aborted) return;
        } catch (error) {
          if (signal.aborted) return;
          if (error instanceof RequestError) {
            if (mine.stopped) return;
            dispatch({ type: 'fail', problem: { code: error.code, message: error.message } });
            return;
          }
        }
        if (attempt >= RETRY_WAIT_MS.length) { if (!mine.stopped) dispatch({ type: 'fail', problem: { code: 'OFFLINE', message: OFFLINE } }); return; }
        dispatch({ type: 'reconnecting' });
        await wait(RETRY_WAIT_MS[attempt], signal);
        if (signal.aborted) return;
      }
    } finally {
      if (live.current === mine) live.current = null;
      if (!stored && conversation.current === conversationId) conversation.current = null;
    }
  }, [cancel]);

  const stop = useCallback(() => {
    const current = live.current;
    if (!current || current.stopped) return;
    current.stopped = true;
    dispatch({ type: 'stopped' });
    // Without an id yet, the request stays open just long enough to learn it.
    if (current.runId) { void cancel(current.key, current.runId); current.controller.abort(); }
  }, [cancel]);
  return { state, ask, stop };
}
