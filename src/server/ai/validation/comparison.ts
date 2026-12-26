import { displayValue } from '../evidence/format.ts';
import type { Fact } from './factsheet.ts';
import { findTerms, GROWTH_KEYS, type Term } from './terms.ts';

/**
 * Two kinds of sentence that need more than a word check, because one wrong word turns them round: one company compared
 * with another, and "we do not have this". Each is read whole. Every word has to be one this file knows, so nothing can
 * ride along on a true statement, and the claim itself is tested against the figures. What cannot be read is refused.
 */
export interface CompanySpot { start: number; end: number; id: string; text: string }
type Finder = (text: string) => CompanySpot[];

/** "FY2024-25" is the year that ends in 2025, as everywhere in India. "2027 crore" and "₹2027" are amounts, and "2027 machines" is a count. */
const YEAR = /\bfy\s?'?(20\d\d|\d\d)(?:\s?[-–/]\s?(\d\d))?(?![\d%])|(?<![\d.,₹$]|₹\s|\brs\.?\s|\binr\s)(20\d\d)(?:[-–/](\d\d))?(?![\d%]|[.,]\d|\s?(?:%|x\b|crores?|cr\b|lakhs?|million|billion|thousand|rupees?|dollars?|rs\b|inr\b|usd\b|times|days|machines|units|people|employees|branches|shares|customers|clients|stores|plants))/gi;
export const yearsIn = (text: string): number[] => [...text.matchAll(YEAR)].map((m) => Number(m[2] ?? m[1] ?? m[4] ?? m[3])).map((y) => (y < 100 ? 2000 + y : y));
const yearOf = (f: Fact) => Number(f.periodEnd?.slice(0, 4));
const words = (list: string) => new Set(list.trim().split(/\s+/));
const cut = (text: string, spots: readonly { start: number; end: number }[]) => [...spots].sort((a, b) => b.start - a.start).reduce((s, { start, end }) => `${s.slice(0, start)} ${s.slice(end)}`, text);
/** What is left once names, measures, figures and years are taken out. */
const restOf = (text: string, spots: readonly { start: number; end: number }[]) => cut(text, spots).replace(/['’]s?\b/g, ' ').replace(/(?:₹|\$|\brs\.?)?\s?\d[\d.,]*\s?(?:%|x\b)?/gi, ' ').toLowerCase().match(/\p{L}+/gu) ?? [];

/** The measures a term stands for when a size is meant: "revenue" is the amount, "revenue growth" the rate. */
function measuresOf(term: Term): Set<string> {
  if (/growth|cagr/i.test(term.text)) return new Set([...term.keys].filter((k) => GROWTH_KEYS.has(k)));
  const main = ['revenue', 'net_income', 'ocf', 'fcf'].filter((k) => term.keys.has(k));
  // "Cash" alone may mean several things. All of them are then compared.
  return main.length === 1 ? new Set(main) : new Set([...term.keys].filter((k) => !GROWTH_KEYS.has(k)));
}
const termsIn = (text: string) => findTerms(text).filter((t) => !/^earned$/i.test(t.text));

/* ---------- one company against another ---------- */
const COMPARES = /\b(?:(higher|greater|larger|bigger|more|above)|(lower|smaller|less|fewer|below))\b/gi;
/** Judgements and words whose sense depends on the measure. The message says what to write instead. */
const LOOSE = /\b(?:better|worse|stronger|weaker|best|worst|superior|inferior|ahead|behind|outpac\w*|outperform\w*|outdo\w*|outshin\w*|beat\w*|leads?|leading|led|leader|trail\w*|lags?|lagg\w*|tops|topped|exceed\w*|surpass\w*|overt\w*|wins?|winner|won|twice|double|half|triple|faster|slower|safer|riskier|healthier|richer|poorer|cheaper|costlier|leaner|fatter|thicker|thinner|than|zyada|jyada|kam|behtar|aage|peeche)\b/i;
/** The same when only one company is named beside figures of two. */
const RIVALS = /\b(?:better|worse|stronger|weaker|superior|inferior|ahead|behind|outpac\w*|outperform\w*|leads?|leading|leader|trail\w*|lags?|tops|wins?|winner)\b/i;
const NOT = /\b(?:not|never|no|nor|neither|without|hardly)\b|n['’]t\b/i;
const COMPARING = words(`a an the and both while whereas but with against versus vs compared to than that at of in for on by between two companies banks lenders is are was were has have had earns earned reports reported posted makes made showed shows its their it one
  higher greater larger bigger more above lower smaller less fewer below much far well clearly slightly also respectively year years quarter ended ending latest last most recent fiscal financial figure figures fy percent crore crores cr lakh lakhs billion million inr usd rupees dollars times
  jan feb mar apr may jun jul aug sep oct nov dec january february march april june july august september october november december`);
const FILLER = /^\s*(?:(?:that|the|at|of|for|in|on|it|is|was)\s+)*$/i;

interface Parsed { /** Null when only one company is named: "ROCE is above Beta's". */ subject: string | null; other: string; sign: 1 | -1; pivotEnd: number; terms: Term[]; spots: CompanySpot[] }
/** Null when the sentence compares no companies. `about` are the companies of the cited figures: "Beta has the higher ROCE" leaves the other one out. */
export function parseComparison(sentence: string, companiesIn: Finder, about: ReadonlySet<string> = new Set()): Parsed | { problem: string } | null {
  const spots = companiesIn(sentence), ids = new Set(spots.map((s) => s.id));
  const marks = [...sentence.matchAll(COMPARES)];
  const after = (m: RegExpExecArray) => { const than = /^(?:above|below)$/i.test(m[0]) ? m.index + m[0].length : /\bthan\b/i.exec(sentence.slice(m.index)) ? sentence.toLowerCase().indexOf('than', m.index) + 4 : null; return than; };
  const pivot = marks.length ? after(marks[0]) : null;
  const other = pivot === null ? undefined : spots.find((s) => s.start >= pivot && FILLER.test(sentence.slice(pivot, s.start)));
  const silent = ids.size === 1 && !other && pivot === null && about.size > 1 && (/\bthe\s+(?:higher|greater|larger|bigger|lower|smaller)\b/i.test(sentence) || RIVALS.test(sentence));
  if (ids.size < 2 && !other && !silent) return null;
  if (ids.size >= 2 && !marks.length && !LOOSE.test(sentence)) return null;
  const problem = (why: string) => ({ problem: `compares companies in a way we cannot check (${why}). Write "A has a higher <measure> than B" or "a lower", one measure at a time` });
  if (ids.size > 2) return problem('more than two are named');
  if (marks.length !== 1) return problem(marks.length ? 'more than one comparison' : 'the wording');
  if (NOT.test(sentence)) return problem('it is said with a "not"');
  const [mark] = marks, terms = termsIn(sentence), sign = mark[1] ? 1 : -1;
  if (!terms.length) return problem('no measure is named');
  const rest = restOf(sentence, [...spots, ...terms]).filter((w) => !COMPARING.has(w));
  if (rest.length) return problem(`the words ${[...new Set(rest)].slice(0, 4).join(', ')}`);
  if (pivot !== null) {
    if (!other) return problem('it is not clear with whom');
    const before = new Set(spots.filter((s) => s.end <= pivot).map((s) => s.id));
    // "At Alpha than at Beta": Alpha may also stand between the word and "than".
    if (before.has(other.id)) return problem('it is not clear which is which');
    return { subject: [...before][0] ?? null, other: other.id, sign, pivotEnd: other.end, terms, spots };
  }
  // "Alpha had the higher ROCE, while Beta's was lower."
  const owner = spots.filter((s) => s.end <= mark.index).at(-1);
  if (!owner || !/\bthe\s+$/i.test(sentence.slice(0, mark.index)) || !/\b(?:has|have|had|earns|earned|reports|reported|posted|shows|showed|makes|made)\b/i.test(sentence.slice(owner.end, mark.index)) || /\b(?:and|or|both)\s+$|&\s*$/i.test(sentence.slice(0, owner.start))) return problem('it is not clear which is which');
  const otherIds = [...new Set([...ids, ...about])].filter((id) => id !== owner.id);
  if (otherIds.length !== 1) return problem('it is not clear with whom');
  return { subject: owner.id, other: otherIds[0], sign, pivotEnd: sentence.length, terms, spots };
}

/** Null when there is nothing to check here, an empty string when it is true, and otherwise what is wrong. */
export function comparisonProblem(sentence: string, cited: readonly Fact[], companiesIn: Finder): string | null {
  // Without a figure of any company the words are left to the passages.
  if (!cited.some((f) => f.company && f.metricKeys?.length)) return null;
  const p = parseComparison(sentence, companiesIn, new Set(cited.flatMap((f) => f.company?.id ?? [])));
  if (!p) return null;
  if ('problem' in p) return p.problem;
  const sets = p.terms.map(measuresOf), shared = [...sets[0]].filter((k) => sets.every((s) => s.has(k)));
  if (!shared.length) return 'compares companies on more than one measure. Write one sentence for each';
  const usable = cited.filter((f) => f.value !== null && !f.derived && f.metricKeys?.length === 1 && shared.includes(f.metricKeys[0]) && f.periodEnd);
  const others = [...new Set(usable.flatMap((f) => (f.company && f.company.id !== p.other ? [f.company.id] : [])))];
  const subject = p.subject ?? (others.length === 1 ? others[0] : null);
  const what = p.terms[0].text;
  if (!subject) return `compares "${what}" with another company, but does not say whose`;
  const of = (id: string) => usable.filter((f) => f.company?.id === id);
  const [mine, theirs] = [of(subject), of(p.other)];
  const named = yearsIn(sentence);
  const newest = (fs: readonly Fact[]) => fs.map((f) => f.periodEnd!).sort().at(-1);
  const pairs = mine.flatMap((a) => theirs.filter((b) => b.periodEnd === a.periodEnd && b.periodType === a.periodType && b.metricKeys![0] === a.metricKeys![0]).map((b) => [a, b] as const)).filter(([a]) => !named.length || named.includes(yearOf(a)));
  if (!pairs.length || named.some((y) => !pairs.some(([a]) => yearOf(a) === y)) || (!named.length && newest(mine) !== newest(theirs))) return `compares "${what}" of two companies, but the cited figures are not both there for the same period`;
  for (const [a, b] of pairs) {
    if (a.unlike || b.unlike) return `compares "${what}" of two companies that measure it in different ways: ${(a.unlike ? a : b).company!.name}: ${a.unlike ?? b.unlike}. Give each figure by itself`;
    if (a.unit === 'currency' && (!a.currency || a.currency !== b.currency)) return `compares "${what}" in two currencies`;
    if (Math.sign(a.value! - b.value!) !== p.sign || displayValue(a.value, a.unit, a.currency) === displayValue(b.value, b.unit, b.currency)) return `says "${what}" is ${p.sign > 0 ? 'higher' : 'lower'} at ${a.company!.name} than at ${b.company!.name}, but the cited figures do not`;
  }
  return '';
}

/** "Alpha's ROCE is higher than Beta's: 33.54% against 15.92%": whose figure is which, by the order of the names. */
export function comparedFigures(sentence: string, numbers: readonly { index: number; end: number }[], companiesIn: Finder): { of: string }[] | null {
  const p = parseComparison(sentence, companiesIn);
  if (!p || 'problem' in p || !p.subject) return null;
  const tail = numbers.filter((n) => n.index >= p.pivotEnd);
  if (tail.length !== 2 || tail.length !== numbers.length || p.spots.some((s) => s.start >= p.pivotEnd) || !/^\s*(?:against|versus|vs\.?|compared\s+(?:with|to))\s*$/i.test(sentence.slice(tail[0].end, tail[1].index))) return null;
  return [{ of: p.subject }, { of: p.other }];
}

/* ---------- what we do not have ---------- */
const LACKS = /\b(?:is|are|was|were)(?:\s+not|n['’]t)\s+(?:available|in\s+(?:the|our)\s+sources)\b|\b(?:is|are)\s+unavailable\b|\bwe\s+(?:do\s+not|don['’]t)\s+have\b/i;
const LACKING = words(`a an the its their for of at in on or and to is are was were isn aren wasn weren not t available unavailable sources source we our have do don this that company bank figure figures number numbers data value year years ended ending full fiscal financial latest annual fy
  jan feb mar apr may jun jul aug sep oct nov dec january february march april june july august september october november december`);
/** Null when the sentence says nothing like it, an empty string when it is true, and otherwise what is wrong. */
export function missingProblem(sentence: string, cited: readonly Fact[], all: readonly Fact[], companiesIn: Finder): string | null {
  if (!LACKS.test(sentence)) return null;
  const terms = termsIn(sentence), spots = companiesIn(sentence);
  if (!terms.length || restOf(sentence, [...spots, ...terms]).some((w) => !LACKING.has(w))) return null;
  const owners = [...new Set(spots.length ? spots.map((s) => s.id) : cited.flatMap((f) => f.company?.id ?? []))];
  const years = yearsIn(sentence);
  if (!owners.length) return null;
  for (const id of owners) for (const term of terms) {
    const keys = measuresOf(term);
    const looked = all.filter((f) => f.company?.id === id && !f.derived && f.periodType !== 'QUARTER' && f.metricKeys?.some((k) => keys.has(k)));
    if (!looked.length || !cited.some((f) => f.company?.id === id)) return `says that "${term.text}" is missing, but it was not looked up`;
    const newest = Math.max(...looked.map(yearOf));
    for (const y of years.length ? years : [newest]) {
      if (looked.some((f) => yearOf(f) === y && f.value !== null)) return `says that "${term.text}" is missing, but we have it`;
      // Of a year after the newest accounts we know that there is nothing. Of an earlier one nobody asked us.
      if (y < newest && !looked.some((f) => yearOf(f) === y)) return `says that "${term.text}" of ${y} is missing, but it was not looked up`;
    }
  }
  return '';
}
