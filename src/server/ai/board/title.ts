import type { BlockContent } from '../../../contracts/board.ts';
import { BOARD_LIMITS } from '../../../contracts/board.ts';
import { metricNames } from '../../../lib/board/rules.ts';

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
  const topic = asked.length && asked.length <= 2 ? metricNames(asked) : BLOCKS[named[0]?.type] ?? (risk ? 'risks' : TOPICS.find(([p]) => p.test(question))?.[1]) ?? (WHOLE.test(question) ? (several ? 'side by side' : 'overview') : null);
  const title = topic && `${names}: ${topic}`;
  return title && title.length <= BOARD_LIMITS.title ? title : topic && names.length <= BOARD_LIMITS.title ? names : shortQuestion(question);
}
