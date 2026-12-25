import type { BlockContent } from '../../../contracts/board.ts';
import { BOARD_LIMITS } from '../../../contracts/board.ts';
import { list, metricNames } from '../../../lib/board/rules.ts';

const BLOCKS: Partial<Record<BlockContent['type'], string>> = { moneyFlow: 'where the money goes', statements: 'the accounts', redFlags: 'accounting checks', price: 'share price' };
const TOPICS: [RegExp, string][] = [
  [/\bmargins?\b/i, 'margins'], [/\b(?:grow\w*|grew)\b/i, 'growth'], [/\breturns?\b/i, 'returns'], [/\bcash\b/i, 'cash'], [/\b(?:debts?|borrow\w*|karz[ae]?)\b/i, 'debt'], [/\bprofits?\b/i, 'profit'], [/\b(?:sales|revenue)\b/i, 'sales'],
];
const WHOLE = /\b(?:overview|summary|summari[sz]e|tell\s+me\s+about|compare[ds]?|versus|vs|how\s+(?:is|are)\s.+\bdoing|look\s+at)\b/i;
/** The question itself, for a subject we have no short name for. */
export function shortQuestion(question: string): string {
  const text = question.replace(/\s+/g, ' ').trim().replace(/[?.!]+$/, '');
  if (text.length <= BOARD_LIMITS.title) return text;
  return `${text.slice(0, BOARD_LIMITS.title - 1).replace(/\s+\S*$/, '')}…`;
}

/** A name that says what was asked: "Infosys: overview", "Infosys and Wipro: margins". Two boards about one company then differ. */
export function boardTitle(question: string, names: string, about: { asked: readonly string[]; named: readonly BlockContent[]; risk: boolean; several: boolean }): string {
  const { asked, named, risk, several } = about;
  // One of several measures would name the wrong board, so all are named, or the first two and how many more.
  const room = (topic: string) => `${names}: ${topic}`.length <= BOARD_LIMITS.title;
  const measures = !asked.length ? null : asked.length <= 2 || room(metricNames(asked)) ? metricNames(asked) : [2, 1].map((n) => list([...asked.slice(0, n).map((k) => metricNames([k])), `${asked.length - n} more`])).find(room);
  const subjects = TOPICS.flatMap(([p, name]) => { const at = question.search(p); return at < 0 ? [] : [{ at, name }]; }).sort((a, b) => a.at - b.at).map((x) => x.name);
  const topic = measures ?? BLOCKS[named[0]?.type] ?? (risk ? 'risks' : (subjects.length ? [3, 2, 1].map((n) => list(subjects.slice(0, n))).find(room) ?? subjects[0] : undefined)) ?? (WHOLE.test(question) ? (several ? 'side by side' : 'overview') : null);
  const title = topic && `${names}: ${topic}`;
  return title && title.length <= BOARD_LIMITS.title ? title : topic && names.length <= BOARD_LIMITS.title ? names : shortQuestion(question);
}
