import { yearsIn, type CompanySpot } from './comparison.ts';
import type { Fact } from './factsheet.ts';
import { extractNumbers, matchesFact, normaliseText } from './grounding.ts';
import { sentencesOf } from './sentences.ts';
import { findTerms } from './terms.ts';

/*
 * What a measure means is said on the page from our own glossary, not by the model. The model's explanations are full of the names of other measures
 * ("profit as a share of revenue"), so a checker cannot tell them from claims, and some of them are wrong.
 */
const DENIES = /\bnot\b|n['’]t\b|\bwrong\b|\bincorrect\b|\bdiffer/i;
/**
 * "It was 21.12%, not 45%" repeats a wrong figure from the question to deny it. No source can hold that figure, so the part
 * of the sentence that denies it is taken out. The right figure stays, and is checked.
 */
export function withoutDenial(text: string, question: string, cited: readonly Fact[]): string {
  const figures = (t: string) => extractNumbers(normaliseText(t)).filter((n) => n.context === 'value');
  const asked = new Set(figures(question).map((n) => n.digits));
  const wrong = (part: string) => DENIES.test(part) && figures(part).some((n) => asked.has(n.digits) && !cited.some((f) => matchesFact({ ...n, claimedSign: 0 }, f))) && !figures(part).some((n) => cited.some((f) => matchesFact({ ...n, claimedSign: 0 }, f)));
  if (!asked.size || !DENIES.test(text)) return text;
  const kept = sentencesOf(text).map((s) => { const parts = s.split(/(?<=[,;])\s+/), good = parts.filter((p) => !wrong(p)); return good.length === parts.length ? s : good.join(' ').replace(/[,;]\s*$/, ''); }).filter(Boolean);
  return kept.join('. ') === sentencesOf(text).join('. ') ? text : kept.map((s) => `${s}.`).join(' ');
}

const IN_BRACKETS = /^\s*\(([^()]{2,160})\)/, BETWEEN_COMMAS = /^,\s+((?:which\s+(?:is|means|shows|measures|compares)|meaning|that\s+is|or|i\.e\.|the|an?)\s+[^,.;:()]{3,130})(?:,|(?=[.:]))/i;
const DEFINES = /^\s*(?:\([^()]*\)\s*)?(?:means?|measures?|compares?|tells?|describes?|shows?\s+(?:how|what)|(?:is|are)\s+(?:the\s+(?:share|part|money|cash|return|profit)|an?\s+(?:measure|ratio)|what|how|profit|loans|money|cash|debt)\b)/i;
/** An explanation says what something is made of. "A year earlier" and "before one-off items" say which figure it is, and stay. */
const EXPLAINS = /\b(?:share|part|portion|percentage|profits?|money|cash|returns?|ratio|measure|loans?|borrowings?|borrowed|sales|revenue|earnings|debts?|costs?|stock|goods|how|what|ebit|npa|compare[ds]?|left|earned|kept|yoy|assets|deposits|interest)\b/i;
const WHICH_ONE = /^(?:(?:or|that\s+is|i\.e\.)\s+)?(?:(?:in|for|during|from|since|as\s+of|at)\s+)?(?:(?:the|an?|its|one|two|three|last|this|that|same|full)\s+)*(?:(?:financial|full|previous|prior|same|next)\s+)*(?:years?|quarters?|months?|period|half)\b|\b(?:earlier|previous(?:ly)?|prior|ago|year\s+before|before\s+that|restated|adjusted|reported|consolidated|standalone|excluding|including|except|up|down|higher|lower)\b|^(?:before|after|until|since|now|then|latest|newest|last|first)\b/i;
/** Takes the model's explanations of a measure out: "(profit as a share of revenue)", ", the share of sales kept as profit," and "Net margin means ...". Nothing with a figure, a year or a company in it is an explanation. */
export function withoutDefinitions(text: string, companiesIn: (t: string) => CompanySpot[]): string {
  const plain = (t: string) => !/\d/.test(t) && !yearsIn(t).length && !companiesIn(t).length;
  let out = text;
  for (const term of findTerms(text).reverse()) {
    const after = out.slice(term.end), m = IN_BRACKETS.exec(after) ?? BETWEEN_COMMAS.exec(after);
    if (m && plain(m[1]) && EXPLAINS.test(m[1]) && !WHICH_ONE.test(m[1])) out = `${out.slice(0, term.end)}${out.slice(term.end + m[0].length)}`;
  }
  const kept = sentencesOf(out).filter((s) => { const [first] = findTerms(s); return !first || !plain(s) || !/^\s*(?:the\s+|a\s+)?$/i.test(s.slice(0, first.start)) || !DEFINES.test(s.slice(first.end)); });
  return kept.length === sentencesOf(out).length ? out : kept.map((s) => `${s}.`).join(' ');
}
