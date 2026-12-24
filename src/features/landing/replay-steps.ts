/** The replay of a question: it is typed, then each change to the board arrives, then it stands finished. Plays once. */
export interface Playing { /** Letters of the question on screen. */ typed: number; /** Changes to the board on screen. */ shown: number }
export const START: Playing = { typed: 0, shown: 0 };
const LETTERS = 2, TYPE_MS = 45, THINK_MS = 650, CHANGE_MS = 800;

/** What comes next and after how long. `next` is null when the replay is over. */
export function nextStep(now: Playing, length: number, changes: number): { next: Playing | null; wait: number } {
  if (now.typed < length) return { next: { typed: Math.min(length, now.typed + LETTERS), shown: 0 }, wait: TYPE_MS };
  if (now.shown < changes) return { next: { ...now, shown: now.shown + 1 }, wait: now.shown === 0 ? THINK_MS : CHANGE_MS };
  return { next: null, wait: CHANGE_MS };
}
/** Blocks whose change has arrived. A block no line speaks about comes at the end. */
export const arrived = (blockFor: readonly (string | null)[], shown: number): ReadonlySet<string> => new Set(blockFor.slice(0, shown).filter((b) => b !== null));
