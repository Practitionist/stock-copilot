import type { Answer } from '../../../contracts/copilot.ts';
import { DEFAULT_TITLE } from './uncited.ts';

/*
 * Takes words out of a draft before it is checked, and puts none in but a number as a word, so it cannot make a wrong sentence pass. A "Yes"
 * answers the question and not the figure: after "is this a safe share?" it would be a verdict. What the board shows is
 * said by our own code, from the board itself.
 */
const YES_NO = /(^|[.!?]\s+)(?:(?:yes|no|yeah|yep|nope|haa?n(?:\s+ji)?|ji(?:\s+haa?n)?|nahi?n?|indeed|absolutely|definitely|certainly|sure|of\s+course|correct|right|true)(?:\s*[,:;!]\s+|\s+[-–—]\s+|\s*—\s*|\.\s+(?=\p{Lu})))+(\p{L}?)/giu;
/** Quoted words belong to the source, so they are taken out of reach first. */
function outsideQuotes(text: string, change: (t: string) => string): string {
  const quotes: string[] = [];
  const held = text.replace(/"[^"]*"|“[^”]*”/g, (q) => `\uE000${quotes.push(q) - 1}\uE001`);
  return change(held).replace(/\uE000(\d+)\uE001/g, (_, i) => quotes[Number(i)]);
}
const NUMBERS = ['three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
/** "The 7 banks" counts companies and is no figure from a source. In words it is read as the count it is, and still checked against how many there are. */
const countInWords = (text: string) => text.replace(/\b(of|among|amongst|the)\s+(\d{1,2})(?=\s+(?:(?:private|public)(?:[\s-]+sector)?\s+)?(?:banks|companies|lenders)\b)/gi, (whole, before: string, n: string) => (NUMBERS[Number(n) - 3] ? `${before} ${NUMBERS[Number(n) - 3]}` : whole));
const withoutYesNo = (text: string) => text.replace(YES_NO, (_, before: string, letter: string) => before + letter.toUpperCase());

const ABOUT_BOARD = /\b(?:the|this|your|research)\s+(?:research\s+)?board\s+(?:now\s+|also\s+)?(?:shows?|covers?|has|holds?|displays?|lists?|compares?|puts|includes?|contains?)\b|\b(?:on|to|from)\s+(?:the|this|your)\s+(?:research\s+)?board\b|\b(?:the|this|a|your)\s+(?:[\p{L}-]+\s+){0,3}(?:chart|table|graph|tiles?)\s+(?:is|now|shows?|covers?|has|displays?|compares?|beside)\b|\bwhat-if\b|\bnot\s+a\s+forecast\b/iu;
/** "Ltd." can end a sentence, "Dr." cannot. */
const SENTENCES = /(?<!\b(?:rs|vs|no|st|dr|mr|mrs|ms)\.)(?<=[.!?])\s+(?=\p{Lu})/iu;
const withoutBoard = (text: string) => text.split(SENTENCES).filter((s) => !ABOUT_BOARD.test(s)).join(' ');

/** `drawn`: this run changed the board. */
export function tidyDraft(answer: Answer, { drawn }: { drawn: boolean }): Answer {
  // "The board of directors has approved" stands in a filing, so a sentence that cites one is left alone.
  const clean = (text: string, ids: readonly string[]) => outsideQuotes(text, (held) => { const t = countInWords(withoutYesNo(held)); return drawn && !ids.some((id) => id.startsWith('p')) ? withoutBoard(t) : t; }).trim();
  let sections = answer.sections.map((s) => ({ ...s, blocks: s.blocks.map((b) => ({ ...b, text: clean(b.text, b.citationIds) })).filter((b) => b.text) })).filter((s) => s.blocks.length);
  let headline = clean(answer.headline, answer.headlineCitationIds), headlineCitationIds = answer.headlineCitationIds;
  // One supported sentence is an answer. It needs no second section to be one.
  if (!sections.length && headline && headlineCitationIds.length) sections = [{ title: DEFAULT_TITLE, blocks: [{ text: headline, citationIds: headlineCitationIds }] }];
  const first = sections[0]?.blocks[0];
  if (!headline && first) { headline = first.text; headlineCitationIds = first.citationIds; }
  return { ...answer, headline, headlineCitationIds, sections };
}
