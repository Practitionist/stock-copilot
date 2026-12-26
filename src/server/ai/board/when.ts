import type { Board } from '../../../contracts/board.ts';
import type { InstrumentRef } from '../../../contracts/company.ts';
import { asksWhatLenderOwes } from '../evidence/lender-debt.ts';
import { searchTerms, topicMetrics } from '../evidence/topics.ts';
import { normaliseText } from '../validation/grounding.ts';
import { asksWhatIf } from './what-if.ts';

/** Words about the board itself. */
export const ABOUT_BOARD = /\b(?:chart|board|table|graph|tiles?|block)s?\b/i;
/** A document, or what somebody said in one. The report we write ourselves is not meant. */
const DOCUMENT = /(?<!\b(?:full|detailed|complete|poor[ai])\s+)\breports?\b|\b(?:notes?|documents?|filings?|pdfs?|files?|upload\w*|transcripts?|concalls?|letters?|says|say(?!\s+(?:which|who|whether|if|what|in)\b)|said|mention\w*|management|commentary)\b/i;
const MEANING = /(?<!\bi\s+)\bmean(?:s|ing)?\b|\b(?:matlab|defin\w+|stands?\s+for|formula|calculat\w*|worked\s+out|explain\s+what|kise\s+kehte|kya\s+hot[aei])\b/i;
const OVERALL = /\b(?:kais[aei]|overview|summar\w*|samjha\w*|tell\s+me\s+about)\b/i;
const DRAWN = '(?:boards?|charts?|graphs?|tables?)', NOT = String.raw`(?:do\s+not|don['’]?t|never|mat|nahi|bina|without|no|not)`;
const LEAVE_IT = new RegExp(String.raw`\b${NOT}\b[^.?!]{0,30}?\b${DRAWN}\b|\b${DRAWN}\b[^.?!]{0,30}?\b(?:mat|nahi|not|alone|as\s+(?:it|they)\s+(?:is|are)|rehne)\b|\b(?:do\s+not|don['’]?t)\s+(?:change|touch|draw|add|show|need|want)\b|\bnahi\s+chahi\w*`, 'i');

/**
 * The companies to draw when a model answered and left the board as it was. Empty when that was right: nobody asked for
 * figures of a company we have, or the board shows them already.
 */
export function companiesToDraw(input: { question: string; /** Named in the question or picked. */ named: readonly InstrumentRef[]; /** Everything the answer looked at. */ known: readonly InstrumentRef[]; board: Board | null; /** Companies with a figure in the answer. */ cited: readonly string[]; /** The answer rests on a document as well. */ quotes: boolean }): InstrumentRef[] {
  const { named, board, cited } = input, question = normaliseText(input.question);
  if (DOCUMENT.test(question) || MEANING.test(question) || LEAVE_IT.test(question) || (board && ABOUT_BOARD.test(question))) return [];
  // "Uska CASA?" names nobody. The figures of the answer show who was meant.
  const companies = (named.length ? named : input.known.filter((c) => cited.includes(c.id))).filter((c) => c.coverage);
  if (!companies.some((c) => cited.includes(c.id))) return [];
  if (asksWhatIf(question)) return companies.length === 1 ? companies : [];
  const topics = companies.map((c) => ({ ...topicMetrics(question, c.entityType), owes: asksWhatLenderOwes(question, c.entityType) }));
  // The ROCE of a bank: a measure is named, and it has none.
  const names = (['GENERAL', 'BANK'] as const).some((t) => topicMetrics(question, t).asked.length > 0), figures = topics.some((t) => t.asked.length > 0 || t.owes || (!names && t.keys.length > 0));
  // "How is it doing?" asks for the main figures. "Who are its clients?" does not, though the answer may hold a figure.
  const general = named.length > 0 && !names && (searchTerms(question, named.flatMap((c) => [c.name, c.symbol])).every((t) => t.movement) || (!input.quotes && OVERALL.test(question)));
  if (!figures && !general) return [];
  if (!board) return companies;
  const shown = new Set(board.blocks.flatMap((b) => ('metricKeys' in b ? b.metricKeys : [])));
  const lacks = companies.some((c, i) => (board.companyIds.includes(c.id) ? topics[i].asked.some((k) => !shown.has(k)) : figures || general));
  return lacks ? companies : [];
}
