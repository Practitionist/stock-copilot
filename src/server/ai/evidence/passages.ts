import type { Passage } from '../../../contracts/index.ts';
import { findAdvisoryLanguage } from '../validation/grounding.ts';
import type { EvidenceLedger } from './ledger.ts';
import { pieces, type Piece } from './sentences.ts';
import { isRiskQuestion, topicText, type Term } from './topics.ts';
import { REMOVED_MARK } from './untrusted.ts';

/** Text every filing carries whatever the company did. It answers no one's question. */
const BOILERPLATE = /under the heading|(?:discussed|described) (?:further )?in (?:Part|Item|Note)|should be read in conjunction|not (?:be )?(?:exhaustive|included, and can be found)|generally discusses \d{4}|incorporated (?:herein )?by reference|forward-looking|in accordance with (?:GAAP|generally accepted|Ind AS|accounting (?:standards|principles))|critical accounting|accounting (?:policy|policies|estimates?|pronouncements?|standards?)|\bASC\s?\d|\bASU\b|adopted? (?:the )?(?:new )?standard|the following (?:table|summari[sz]es|discussion)|see (?:Note|Part|Item)\b|refer to (?:Note|Part|Item)\b|any of the foregoing|materially adversely affect the company’s business|reasonable assurance|internal control over financial reporting|table of contents|hereby|pursuant to|(?:recogni[sz]es?|records?|measures?|accounts for|classif(?:y|ies)) (?:[\w-]+ ){0,8}(?:when|as|at|over|using|based on|in the period|upon)\b/i;
/** What might happen, not what did. Shown only when the question is about risk. */
const POSSIBLE = /\b(?:could|may|might|can|would)\b/i;
/** Words so common in a filing that a sentence needs to say what happened to them. */
const WIDE = /^(?:sales|profit|cash|spend)\b/;
/** Opens a statement about the whole company, not about one region or product. */
const WHOLE = /^(?:total|net|the company|our|we|revenues?|sales|overall|consolidated|gross|operating|cash|profit|earnings)\b/i;
const HAPPENED = /\b(?:increas|decreas|grew|declin|fell|rose|higher|lower|flat|up|down|generated|used|doubl|halv)\w*/i;
/** A sentence that opens like this leans on the one before it. */
const LEANS = /^(?:such|these|those|this|that|they|it|its|their|as a result|in addition|following|further|furthermore|also|however|other|additionally|potential outcomes|the (?:increase|decrease|foregoing|remaining|change))\b/i;
const PAGE_FOOTER = /\bform 10-[kq]\b.*\|\s*\d+$|^\d+$/i;

const MAX_QUOTES = 3;
const MIN_CHARS = 45;
/** In a person's own note a sentence may be short: "The plant opens in March." */
const MIN_SHORT = 15;
const MAX_CHARS = 700;
const yearOf = (cell: string) => /^(?:fy\s?)?(?:19|20)\d\d$/i.test(cell.trim());
export const cellsOf = (row: string): string[] => row.split(/\s*\|\s*/).filter(Boolean);

/** The rows from a table's heading down to this one, with its introduction. Null when the heading does not line up with the row. */
function tableQuote(all: readonly Piece[], at: number, text: string): string | null {
  let top = at;
  while (top > 0 && all[top - 1].row && !PAGE_FOOTER.test(all[top - 1].text)) top -= 1;
  const heading = cellsOf(all[top].text), row = cellsOf(all[at].text);
  // Without the years above it, or with one column more or less, a row of numbers says nothing.
  if (top === at || !heading.some(yearOf) || ![row.length, row.length - 1].includes(heading.length) || (heading.length === row.length && yearOf(heading[0]))) return null;
  const intro = all[top - 1];
  if (!intro || intro.row || !/:$/.test(intro.text) || !/\b(?:millions?|thousands?|billions?|crores?|lakhs?|percent)\b/i.test(intro.text)) return null;
  const quote = text.slice(intro.from, all[at].to);
  return quote.length <= MAX_CHARS ? quote : null;
}

interface Candidate { passage: Passage; quote: string; score: number; filed: string }
/** Names of places, products and people, and figures: the marks of a sentence about this company and no other. */
const specifics = (s: string) => new Set([...s.matchAll(/(?<=[\p{L}\d,’')] )(?!Company|Item|Part|Form|Note)\p{Lu}[\p{L}\d.’-]+|\d[\d,.]*%?/gu)].map((m) => m[0])).size;

function candidatesIn(passage: Passage, text: string, terms: readonly Term[], question: string, short: boolean): Candidate[] {
  const all = pieces(text);
  const risk = isRiskQuestion(question);
  const topics = topicText(question);
  const subjects = terms.filter((t) => !t.movement);
  const inRisk = /risk factors/i.test(passage.section ?? '');
  const filed = passage.filing.filedAt ?? passage.filing.periodEnd ?? '';
  // One subject must be there; with three or more, at least two.
  const needed = subjects.length >= 3 ? 2 : 1;
  const narrow = subjects.some((t) => !WIDE.test(t.word));
  return all.flatMap((p, i): Candidate[] => {
    const s = p.text;
    const matched = subjects.filter((t) => t.find.test(s));
    const hits = matched.length;
    if (p.row) {
      if (PAGE_FOOTER.test(s)) return [];
      const label = cellsOf(s)[0];
      // The row itself must be about the subject, not a number that happens to match.
      const quote = subjects.some((t) => t.find.test(label)) ? tableQuote(all, i, text) : null;
      // The rest of the question can be answered by the table's introduction: "net sales by segment".
      const covered = quote ? subjects.filter((t) => t.find.test(s) || t.find.test(quote.split('\n')[0])).length : 0;
      return quote && covered >= needed && !(matched.every((t) => WIDE.test(t.word))) ? [{ passage, quote, score: covered * 3 + 2, filed }] : [];
    }
    if (s.length < (short ? MIN_SHORT : MIN_CHARS) || !/[.!?]["”’)]*$/.test(s) || BOILERPLATE.test(s)) return [];
    const detail = specifics(s);
    if (risk) {
      const about = subjects.filter((t) => !/^risk/.test(t.word));
      const named = about.filter((t) => t.find.test(s)).length;
      if (about.length ? named === 0 : !inRisk || !topics.some((t) => t.test(s))) return [];
      // A warning that names nothing would fit any company, so it only alarms.
      if (detail < 2) return [];
    } else if (hits < needed || (!short && matched.every((t) => WIDE.test(t.word)) && (narrow || !HAPPENED.test(s) || !WHOLE.test(s))) || (POSSIBLE.test(s) && detail < 2) || (inRisk && hits < 2 && detail < 1)) return [];
    let from = p.from;
    if (LEANS.test(s)) {
      const before = all[i - 1];
      if (!before || before.row || before.text.length < MIN_CHARS || BOILERPLATE.test(before.text) || text.slice(before.to, p.from).includes('\n')) return [];
      from = before.from;
    }
    const quote = text.slice(from, p.to);
    if (quote.length > MAX_CHARS) return [];
    const early = subjects.some((t) => t.find.test(s.slice(0, 90))) ? 1 : 0;
    const moved = terms.some((t) => t.movement && t.find.test(s)) ? 2 : 0;
    return [{ passage, quote, score: hits * 3 + early + moved + Math.min(detail, 4) * 0.5 + (POSSIBLE.test(s) ? -1 : 0) + (inRisk === risk ? 0.5 : 0), filed }];
  });
}

const FRESH_MS = 330 * 86_400_000;
const PAST = /\b(?:19|20)\d\d\b|\b(?:last|previous|past|earlier|prior|both|two|three|over\s+the)\b|\byears\b/i;

const wordSet = (s: string) => new Set(s.toLowerCase().match(/\p{L}{3,}/gu) ?? []);
function alike(a: string, b: string): boolean {
  const [x, y] = [wordSet(a), wordSet(b)];
  const shared = [...x].filter((w) => y.has(w)).length;
  return shared / Math.max(1, Math.min(x.size, y.size)) > 0.7;
}

/** Sentences that speak about what was asked, word for word. None is a fine answer: a passage that does not fit only misleads. */
export function choosePassages(found: readonly Passage[], ledger: EvidenceLedger, terms: readonly Term[], question: string, /** Also short and plain sentences. For a document somebody chose, where nothing better is found. */ short = false): { passage: Passage; id: string; quote: string }[] {
  // Last year's report answers a question about now with old news.
  const newest = Math.max(...found.map((p) => Date.parse(p.filing.filedAt ?? p.filing.periodEnd ?? '') || 0));
  const current = PAST.test(question) ? found : found.filter((p) => newest - (Date.parse(p.filing.filedAt ?? p.filing.periodEnd ?? '') || 0) < FRESH_MS);
  const candidates = current.flatMap((passage) => {
    const stored = ledger.addPassage(passage);
    return stored ? candidatesIn(passage, stored.text, terms, question, short).map((c) => ({ ...c, id: stored.id })) : [];
  }).filter((c) => !c.quote.includes('"') && !c.quote.includes(REMOVED_MARK) && !findAdvisoryLanguage(c.quote).length)
    .sort((a, b) => b.score - a.score || b.filed.localeCompare(a.filed) || a.id.localeCompare(b.id));
  const chosen: typeof candidates = [];
  for (const c of candidates) {
    if (chosen.length === MAX_QUOTES) break;
    // One quote for each passage, so its number always opens exactly these words.
    if (chosen.some((o) => o.id === c.id)) continue;
    // Reports repeat themselves from year to year. Of two alike, the newer one is kept.
    const twin = chosen.findIndex((o) => alike(o.quote, c.quote));
    if (twin >= 0) { if (c.filed > chosen[twin].filed && c.score >= chosen[twin].score - 1) chosen[twin] = c; continue; }
    chosen.push(c);
  }
  const best = chosen[0]?.score ?? 0;
  return chosen.filter((c) => c.score >= best * 0.6).map(({ passage, id, quote }) => ({ passage, id, quote }));
}
