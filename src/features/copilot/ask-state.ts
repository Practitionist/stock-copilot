import type { AskRequest, CopilotEvent, MessageContent } from '../../contracts/copilot.ts';

export interface ThreadItem { key: string; runId: string | null; content: MessageContent; /** What was done to get here, for an answer that arrived while the page was open. */ steps?: string[] }
export type AskInput = Omit<AskRequest, 'idempotencyKey' | 'conversationId'>;
export interface Problem { code: string; message: string }
/** Until the server has said whether the stopped answer used the allowance. */
export const STOPPED_NOTE: MessageContent = { type: 'error', message: 'Stopped.', charged: false };
export interface AskState {
  items: ThreadItem[];
  /** The question being worked on. Null when idle. `key` ties events to it. */
  running: { key: string; input: AskInput; runId: string | null; steps: string[]; reconnecting: boolean } | null;
  /** The last question that failed before an answer was stored, kept so it can be sent again. */
  failed: { input: AskInput; problem: Problem } | null;
  conversationId: string | null;
  /** The newest board version this conversation has told us about. Load it when it differs from the one on screen. */
  board?: { boardId: string; version: number };
}
type Action =
  | { type: 'ask'; input: AskInput; key: string; conversationId: string; /** Title of the lens it is asked with. */ guide?: string }
  | { type: 'event'; event: CopilotEvent; key: string }
  | { type: 'reconnecting' }
  | { type: 'fail'; problem: Problem }
  /** Shown at once. What the server says about it replaces the note later. */
  | { type: 'stopped' }
  | { type: 'settled'; key: string; runId: string | null; message: MessageContent };

/** The lens of a question that was refused because the lens has been taken offline. The server says CONFLICT for nothing else here. */
export const retiredGuide = (failed: AskState['failed']): string | undefined => (failed?.problem.code === 'CONFLICT' ? failed.input.lensSlug : undefined);
/** Asking the same again takes the place of the question that failed. */
const withoutFailed = ({ items, failed }: AskState, text: string): ThreadItem[] => { const last = items.at(-1)?.content; return failed && last?.type === 'question' && last.text === text ? items.slice(0, -1) : items; };

/** A plan that could not be started goes back to waiting, with the steps as they were changed. The server knows if it cannot. */
const withPlan = (items: ThreadItem[], { plan }: AskInput, status: 'APPROVED' | 'WAITING'): ThreadItem[] => (plan ? items.map((i) => (i.content.type === 'plan' && i.content.planId === plan.id ? { ...i, content: { ...i.content, status, plan: { ...i.content.plan, steps: plan.steps } } } : i)) : items);

export function reduceAsk(state: AskState, action: Action): AskState {
  const { running } = state;
  switch (action.type) {
    case 'ask':
      return {
        ...state, failed: null, conversationId: action.conversationId, running: { key: action.key, input: action.input, runId: null, steps: [], reconnecting: false },
        // Starting a plan asks nothing new: the plan itself changes to approved.
        items: action.input.plan ? withPlan(state.items, action.input, 'APPROVED') : [...withoutFailed(state, action.input.question), { key: `${action.key}:q`, runId: null, content: { type: 'question', text: action.input.question, depth: action.input.depth, ...(action.guide ? { guide: action.guide } : {}) } }],
      };
    case 'reconnecting': return running ? { ...state, running: { ...running, reconnecting: true } } : state;
    case 'fail': return running ? { ...state, running: null, items: withPlan(state.items, running.input, 'WAITING'), failed: { input: running.input, problem: action.problem } } : state;
    case 'stopped': return running ? { ...state, running: null, items: [...state.items, { key: `${running.key}:a`, runId: running.runId, content: STOPPED_NOTE }] } : state;
    case 'settled': return { ...state, items: state.items.map((i) => (i.key === `${action.key}:a` ? { ...i, runId: action.runId, content: action.message } : i)) };
    case 'event': {
      const { event } = action;
      // An event of a question that was stopped must not touch the one asked after it.
      if (!running || running.key !== action.key) return state;
      if (event.type === 'started') return { ...state, conversationId: event.conversationId || state.conversationId, running: { ...running, runId: event.runId, reconnecting: false } };
      if (event.type === 'progress') return running.steps.at(-1) === event.label ? state : { ...state, running: { ...running, reconnecting: false, steps: [...running.steps, event.label] } };
      if (event.type === 'error') return { ...state, running: null, items: withPlan(state.items, running.input, 'WAITING'), failed: { input: running.input, problem: { code: event.code, message: event.message } } };
      // The same message follows in `done`, which ends the wait.
      if (event.type === 'plan') return state;
      if (event.type === 'board') return { ...state, board: { boardId: event.boardId, version: event.version }, running: { ...running, reconnecting: false } };
      const change = event.message.type === 'answer' ? event.message.board : undefined;
      return { ...state, ...(change ? { board: { boardId: change.boardId, version: change.version } } : {}), running: null, items: [...state.items, { key: `${action.key}:a`, runId: event.runId, content: event.message, steps: running.steps }] };
    }
  }
}
