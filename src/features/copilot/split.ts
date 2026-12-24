/** How the window is shared between chat and board. Kept in a cookie, so the server draws it right the first time. */
export interface Split { /** Per cent of the width for the chat. */ chat: number; hidden: 'chat' | 'board' | null }
export const SPLIT_COOKIE = 'workspace_split';
export const SPLIT = { least: 24, most: 55, start: 32, step: 2 } as const;
export const clampSplit = (n: number): number => Math.min(SPLIT.most, Math.max(SPLIT.least, Math.round(n * 10) / 10));

export function readSplit(cookie: string | undefined): Split {
  const m = /^(\d{1,2}(?:\.\d)?)(?:-(chat|board))?$/.exec(cookie ?? '');
  return m ? { chat: clampSplit(Number(m[1])), hidden: (m[2] as Split['hidden']) ?? null } : { chat: SPLIT.start, hidden: null };
}
export const writeSplit = (s: Split): string => `${s.chat}${s.hidden ? `-${s.hidden}` : ''}`;
/** Where the divider goes for a key, or null when the key is not for it. */
export function splitForKey(key: string, chat: number): number | null {
  const to = { ArrowLeft: chat - SPLIT.step, ArrowRight: chat + SPLIT.step, Home: SPLIT.least, End: SPLIT.most }[key];
  return to === undefined ? null : clampSplit(to);
}
