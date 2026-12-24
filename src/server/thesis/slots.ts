import type { ThesisStatusValue } from '../../contracts/thesis.ts';

/** A plan limits theses that are being checked. One with nothing to check yet gives the person nothing, so it takes no place. */
export const NOT_COUNTED: readonly ThesisStatusValue[] = ['ARCHIVED', 'DRAFT'];
/** Unchecked theses are free, but only this many beyond the plan's limit, so they cannot be piled up and switched on later. */
export const EXTRA_UNCHECKED = 3;

/** Why one more thesis cannot be kept, or null. `active` and `unchecked` leave out the thesis being saved. */
export function slotProblem(next: ThesisStatusValue, { active, unchecked, limit }: { active: number; unchecked: number; limit: number }): string | null {
  if (next === 'ARCHIVED') return null;
  if (next !== 'DRAFT' && active >= limit) return `Your plan tracks up to ${limit} theses. Archive one, or change plan to add more.`;
  if (active + unchecked >= limit + EXTRA_UNCHECKED) return `You have ${active + unchecked} theses, and ${unchecked} of them cannot be checked yet. Archive one before you add another.`;
  return null;
}
