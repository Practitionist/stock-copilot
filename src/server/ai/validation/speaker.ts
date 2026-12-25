import type { Speaker } from '../../filings/read/speakers.ts';
import { quotationsIn, quoteIsVerbatim } from './answer.ts';
import { extractNumbers } from './grounding.ts';
import { sentencesOf } from './sentences.ts';

/**
 * In the transcript of a call an analyst's guess stands next to what the company says. This checks that each sentence
 * gives words to the side that said them. It looks at the cited passages that hold the sentence's quotation or figures,
 * or at all of them when it has neither.
 */
export interface Spoken { text: string; speaker: Speaker }
const ANALYST = /\banalysts?\b|\basked\b|\bask(?:s|ing)?\b|\bquestion(?:s|ed|er)?\b/i;
const MANAGEMENT = /\bmanagement\b|\bthe\s+company\b|\bthe\s+(?:bank|firm)\b|\b(?:ceo|cfo|coo|chro)\b|\bchief\s+\w+(?:\s+\w+)?\s+officer\b|\bmanaging\s+director\b/i;
const SAID = '(?:said|says|told|expects?|expected|guided|guides|sees?|saw|plans?|planned|believes?|put|puts|confirmed|added|noted|explained|does\\s+not|will)';
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** The full name, or the family name as answers use it later on. */
const names = (s: Speaker, text: string) => new RegExp(`(?<!\\p{L})(?:${[s.name, s.name.split(' ').at(-1)!].filter((n) => n.length > 2).map(escape).join('|')})(?!\\p{L})`, 'u').test(text);
const says = (who: string, text: string) => new RegExp(`(?:${who})[^.;]{0,40}?\\b${SAID}\\b`, 'iu').test(text);

export function findSpeakerProblems(text: string, cited: readonly Spoken[], everyone: readonly Speaker[]): string[] {
  if (!cited.length) return [];
  const problems = sentencesOf(text).flatMap((sentence): string[] => {
    const quotes = quotationsIn(sentence), figures = extractNumbers(sentence).filter((n) => n.context === 'value').map((n) => n.digits);
    const holds = cited.filter((c) => quotes.some((q) => quoteIsVerbatim(q, c.text)) || (!quotes.length && figures.length > 0 && figures.some((f) => new RegExp(`(?<![\\d.,])${escape(f)}(?![\\d]|[.,]\\d)`).test(c.text))));
    const from = holds.length ? holds : cited, all = (role: Speaker['role']) => from.every((c) => c.speaker.role === role);
    const others = everyone.filter((s) => !from.some((c) => c.speaker.name === s.name) && names(s, sentence)), people = (role: Speaker['role']) => everyone.filter((s) => s.role === role && names(s, sentence));
    const analyst = ANALYST.test(sentence) || people('analyst').length > 0, management = MANAGEMENT.test(sentence) || people('management').length > 0;
    const company = says(MANAGEMENT.source, sentence) || people('management').some((s) => says(escape(s.name.split(' ').at(-1)!), sentence));
    if (all('analyst') && (!analyst || (company && !from.some((c) => names(c.speaker, sentence))))) return ['rests on what an analyst said, not the company. Say that an analyst said it, or leave it out'];
    if (all('management') && analyst && !management) return ['gives the company’s words to an analyst'];
    if (all(null) && management) return ['the document does not say that this speaker belongs to the management. Use the name'];
    if (holds.length && others.length && !from.some((c) => names(c.speaker, sentence)) && others.some((s) => says(escape(s.name.split(' ').at(-1)!), sentence)) && !analyst) return [`gives the words of ${from[0].speaker.name} to ${others[0].name}`];
    return [];
  });
  return [...new Set(problems)];
}
