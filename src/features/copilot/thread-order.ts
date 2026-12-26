import type { AskState } from './ask-state';

/** The question an answer belongs to. Between a full report and its question stands the plan. */
export function questionOf(items: AskState['items'], at: number) {
  const before = items.slice(0, at).findLast((x) => x.content.type !== 'plan')?.content;
  return before?.type === 'question' ? before : undefined;
}
