/** What is being typed at the cursor: "@inf" names a company, "/" at the very start asks for an action. */
export interface Token { kind: 'company' | 'action'; query: string; from: number; to: number }
const COMPANY = /(?:^|\s)@([\p{L}\p{N}&.'’-]*(?: [\p{L}\p{N}&.'’-]+)?)$/u;
const ACTION = /^\s*\/([a-z]*)$/i;

export function tokenAt(text: string, caret: number): Token | null {
  const before = text.slice(0, caret);
  const action = ACTION.exec(before);
  if (action) return { kind: 'action', query: action[1].toLowerCase(), from: before.indexOf('/'), to: caret };
  const company = COMPANY.exec(before);
  return company ? { kind: 'company', query: company[1], from: caret - company[1].length - 1, to: caret } : null;
}
/** Puts words in the place of a token. Says where the cursor goes, after one space. */
export function replaceToken(text: string, token: Pick<Token, 'from' | 'to'>, words: string): { text: string; caret: number } {
  const after = text.slice(token.to).replace(/^ /, '');
  const start = `${text.slice(0, token.from)}${words}${words && !words.endsWith('@') ? ' ' : ''}`;
  return { text: start + after, caret: start.length };
}

export interface Action { id: 'compare' | 'screen' | 'report' | 'undo'; label: string; hint: string }
const ACTIONS: readonly Action[] = [
  { id: 'compare', label: 'Compare', hint: 'Put another company beside this one' },
  { id: 'screen', label: 'Screen', hint: 'List companies that meet a condition' },
  { id: 'report', label: 'Report', hint: 'Ask for a full report instead of a quick answer' },
  { id: 'undo', label: 'Undo', hint: 'Take back the last change to the board' },
];
/** Only what would work now. */
export const actionsFor = (query: string, can: { report: boolean; undo: boolean }): Action[] => ACTIONS.filter((a) => a.id.startsWith(query) && (a.id !== 'report' || can.report) && (a.id !== 'undo' || can.undo));
export const SCREEN_START = 'Which Indian companies have ', SCREEN_EXAMPLE = 'ROCE above 20%';
/** With a company on the board, "Compare with Wipro" is a plain order: quick, and it uses no allowance. */
export const compareStart = (onBoard: boolean, picked: readonly string[]): string => (onBoard ? 'Compare with @' : picked[0] ? `Compare ${picked[0]} with @` : 'Compare @');
