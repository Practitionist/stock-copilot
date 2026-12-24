import type { ThesisStatusValue } from '@/contracts';

/** One plain sentence per status. States what happened, never what to do with the shares. */
export const STATUS_TEXT: Record<ThesisStatusValue, string> = {
  INTACT: 'The reasons we could check still hold.',
  WATCH: 'A reason still holds, but it is getting weaker.',
  BROKEN: 'At least one reason does not meet your limit.',
  DRAFT: 'Your reasons are saved. We have no figure or filing to check them against yet, and will tell you when we do.',
  ARCHIVED: 'This is kept for your records and is not checked any more.',
};
/** What needs reading first. */
export const STATUS_ORDER: Record<ThesisStatusValue, number> = { BROKEN: 0, WATCH: 1, INTACT: 2, DRAFT: 3, ARCHIVED: 4 };
