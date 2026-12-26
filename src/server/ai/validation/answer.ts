import { isCitedChange } from './changes.ts';
import type { Answer } from '../../../contracts/copilot.ts';
import { companyFinder, findBindingProblems, findCompanyProblems, passageUnit, type BindingCandidate, type Company } from './binding.ts';
import { readPlainly } from './plain.ts';
import { findClaimProblems, sentencesOf, seriousWords, stem } from './claims.ts';
import { missingProblem } from './comparison.ts';
import { clausesOf, holds, isIt, notesIn, PERIOD, QUARTER, saysTheSame, spanOf } from './missing.ts';
import { findTerms } from './terms.ts';
import type { Fact } from './factsheet.ts';
import { CODE_GAPS, gapSubject, isCodeGap, renderGap, safeTitle } from './uncited.ts';
import type { Speaker } from '../../filings/read/speakers.ts';
import { findCauseProblems } from './cause.ts';
import { findSpeakerProblems } from './speaker.ts';
import {
  appearsInCitedLabel, extractNumbers, findAdvisoryLanguage, GROUNDING_VALIDATOR_VERSION, matchesFact, normaliseText,
  type ExtractedNumber,
} from './grounding.ts';

/**
 * Validator v6 for a whole Answer. Pure code: no model decides whether a claim is supported.
 * A block passes only if it cites at least one known id, every number matches a cited fact or
 * appears with the same value and unit in a cited passage, every quotation is verbatim in a cited
 * passage, years and fiscal periods are ones the source mentions, and it contains no advice. The headline follows the same rules.
 *
 * A number must also sit with the right measure, period, company and direction, and every cited source
 * must belong to the company the statement is about (see binding.ts). Anything said in words beyond a
 * cited figure needs a cited passage with those words (see claims.ts). One company compared with another, and "we do not have
 * this", are read whole and tested against the figures (see comparison.ts). Titles come from a fixed list and
 * gaps from one template (see uncited.ts). None of this proves that an inference is true.
 */
export interface EvidencePassage { id: string; text: string; /** Document title and period. Counts for years only, never for figures. */ about?: string; /** Companies this text may speak for. Undefined = not known, so not checked. */ companyIds?: ReadonlySet<string>; /** Who says it, in the transcript of a call. */ speaker?: Speaker | null }
export interface EvidenceIndex { facts: ReadonlyMap<string, Fact>; passages: ReadonlyMap<string, EvidencePassage>; /** Company names, so the digits in "3M India" or "360 ONE" are not read as figures. */ names?: ReadonlySet<string>; companies?: ReadonlyMap<string, Company>; /** Pairs of facts whose change our own code has worked out: "f5 f1", the older first. A model may give the size of no other change. */ changes?: ReadonlySet<string>; subject?: string | null; /** The question is about a person's own documents. What is not in them is said of them, whatever our database holds. */ aboutDocuments?: boolean }

export type AnswerIssueKind = 'missing_citation' | 'unknown_citation' | 'unsupported_number' | 'misattributed_number' | 'wrong_company' | 'unsupported_claim' | 'serious_claim' | 'wrong_speaker' | 'altered_quote' | 'advisory_language' | 'empty';
export interface AnswerIssue { where: string; kind: AnswerIssueKind; detail: string }
export interface AnswerValidation { ok: boolean; issues: AnswerIssue[]; validatorVersion: string }

const squash = (s: string) =>
  normaliseText(s).replace(/[‘’‛′]/g, "'").replace(/[“”„″]/g, '"').replace(/[‐‑‒–—−]/g, '-').replace(/\s+/g, ' ').trim().toLowerCase();

/** Verbatim apart from whitespace, case and typographic quotes or dashes. */
export function quoteIsVerbatim(quote: string, source: string): boolean {
  const q = squash(quote).replace(/^["'.\s…]+|["'\s…]+$/g, '');
  if (!q) return false;
  const text = squash(source);
  for (let at = text.indexOf(q); at !== -1; at = text.indexOf(q, at + 1)) {
    // "5 crore" must not match inside "15 crore", nor "12" inside "12.5".
    const before = text.slice(Math.max(0, at - 2), at);
    const after = text.slice(at + q.length, at + q.length + 2);
    const splitsStart = /^\d/.test(q) ? /\d[.,]?$/.test(before) : /^\p{L}/u.test(q) && /\p{L}$/u.test(before);
    const splitsEnd = /\d$/.test(q) ? /^[.,]?\d/.test(after) : /\p{L}$/u.test(q) && /^\p{L}/u.test(after);
    if (!splitsStart && !splitsEnd) return true;
  }
  return false;
}

const QUOTED = /"([^"]{2,1500})"/g;
/** Quotations of three or more words. Shorter ones are treated as terms, not quotes. */
export function quotationsIn(text: string): string[] {
  const straight = normaliseText(text).replace(/[“”„″]/g, '"');
  return [...straight.matchAll(QUOTED)].map((m) => m[1]).filter((q) => q.trim().split(/\s+/).length >= 3);
}

const NEGATIVE = /\b(?:fell|fall(?:s|en|ing)?|declin\w*|decreas\w*|drop\w*|reduc\w*|lower|down|loss(?:es)?|shr[aiu]nk\w*|contract(?:ed|ion)|negative|erosion|slipp\w*)\b/i;
const POSITIVE = /\b(?:grew|grow\w*|rose|ris(?:e|es|en|ing)|increas\w*|gain\w*|higher|up|improv\w*|expan\w*|positive|jump\w*|surg\w*|climb\w*)\b/i;

function sentenceAround(text: string, from: number, to: number): string {
  const start = Math.max(text.lastIndexOf('. ', from), text.lastIndexOf('\n', from)) + 1;
  const dot = text.indexOf('. ', to);
  return text.slice(start, dot === -1 ? undefined : dot);
}

/** The sentences or rows where the number has the same value and kind of unit and no contradicting direction. No rounding is allowed. */
function sentencesWith(n: ExtractedNumber, passage: string): string[] {
  const text = normaliseText(passage);
  return extractNumbers(text).filter((p) => {
    if (p.isPercent !== n.isPercent || p.isMultiple !== n.isMultiple || p.isPoints !== n.isPoints) return false;
    // A bare "500" in prose never stands in for "₹500" or "500 crore", in either direction.
    if (p.currency !== n.currency) return false;
    if ((p.multiplier === 1) !== (n.multiplier === 1)) return false;
    if (Math.abs(Math.abs(p.value) - Math.abs(n.value)) > 1e-9 * Math.max(1, Math.abs(n.value))) return false;
    if (n.claimedSign === 0) return true;
    if (p.claimedSign !== 0) return p.claimedSign === n.claimedSign;
    const sentence = sentenceAround(text, p.index, p.end);
    const opposite = n.claimedSign === 1 ? NEGATIVE : POSITIVE;
    const same = n.claimedSign === 1 ? POSITIVE : NEGATIVE;
    return !opposite.test(sentence) || same.test(sentence);
  }).map((p) => passageUnit(text, p.index));
}

// "twenty percent", "two crore", "doubled": the digit check cannot see these, so they must be in the source words.
const WORD = 'one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|half|quarter|third';
const NUMBER_WORDS = new RegExp(
  String.raw`\b(?:(?:${WORD})(?:[\s-]+(?:and\s+|a\s+)?(?:${WORD}))*\s+(?:per\s?cent|percent|percentage\s+points?|basis\s+points?|lakhs?|crores?|million|billion|trillion|times|rupees|dollars)|(?:${WORD})[\s-]?fold|doubl(?:ed|ing|es)|tripl(?:ed|ing|es)|quadrupl(?:ed|ing|es)|halv(?:ed|ing|es))\b`,
  'gi',
);

/** "5 days" passes the count rule as prose, but in finance it is a value (receivable days). */
const isDayValue = (n: ExtractedNumber, text: string) => n.context === 'count' && !n.isOrdinal && /^\s+days?\b/i.test(text.slice(n.end));

const MONTH = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?';
const MONTH_AFTER = new RegExp(`^(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}\\b`, 'i');
const MONTH_BEFORE = new RegExp(`\\b${MONTH}\\s+$`, 'i');
/** The day in "31 March 2025". Null when `n` is not part of a date. True when a cited source has that same day and month. */
function dateSupported(n: ExtractedNumber, text: string, sources: readonly string[]): boolean | null {
  if (!/^\d{1,2}$/.test(n.digits) || n.value < 1 || n.value > 31 || n.isPercent || n.currency !== null || n.multiplier !== 1) return null;
  const month = (MONTH_AFTER.exec(text.slice(n.end)) ?? MONTH_BEFORE.exec(text.slice(0, n.index)))?.[1];
  if (!month) return null;
  const either = new RegExp(`(?<!\\d)0?${n.value}(?:st|nd|rd|th)?\\s+(?:of\\s+)?${month}|\\b${month}[a-z]*\\.?\\s+0?${n.value}(?!\\d)`, 'i');
  return sources.some((s) => either.test(s));
}

const FISCAL = /\bfy\s?'?(20\d\d|\d\d)(?:\s?[-–/]\s?(20\d\d|\d\d))?(?!\d)/gi;
const fullYear = (s: string) => (s.length === 2 ? 2000 + Number(s) : Number(s));
const fiscalYears = (text: string) => [...text.matchAll(FISCAL)].map((m) => ({ raw: m[0], year: fullYear(m[2] ?? m[1]) }));

/**
 * "Capex of ₹200 crore in FY27" is wrong if the source says FY26, even though the amount is right.
 * A period passes when a cited source names it, or names a date that can belong to it: a year to
 * March or December 2026 is FY26, and a quarter to September 2026 is FY27 in India and FY26 elsewhere.
 */
function unsupportedYears(text: string, sources: readonly string[]): string[] {
  const named = new Set<number>();
  const dated = new Set<number>();
  for (const s of sources) {
    for (const f of fiscalYears(s)) { named.add(f.year); named.add(f.year - 1); }
    for (const [, y, end] of s.matchAll(/(?<!\d)(20\d\d|19\d\d)(?:[-–/](\d\d))?(?!\d)/g)) { dated.add(Number(y)); if (end) dated.add(Number(y) + 1); }
  }
  const quarterly = sources.some((s) => /\bquarter\b/i.test(s));
  const fiscal = fiscalYears(text);
  const exact = new Set(sources.flatMap((s) => fiscalYears(s).map((f) => f.year)));
  const bad = fiscal.filter(({ year }) => !exact.has(year) && !dated.has(year) && !(quarterly && dated.has(year - 1))).map((f) => f.raw);
  const withoutFiscal = text.replace(FISCAL, (m) => ' '.repeat(m.length));
  for (const n of extractNumbers(withoutFiscal)) if (n.context === 'year' && n.digits.length === 4 && !dated.has(n.value) && !named.has(n.value)) bad.push(n.raw);
  return bad;
}

function maskNames(text: string, names: ReadonlySet<string> | undefined): string {
  let masked = text;
  for (const name of names ?? []) {
    if (!/\d/.test(name)) continue;
    // Also the short form people write: "3M" for "3M India Ltd".
    const short = name.split(' ').slice(0, 2).join(' ');
    for (const form of [name, short]) if (/\p{L}/u.test(form) && form.length >= 4) masked = masked.replaceAll(form, form.replace(/\d/g, 'N'));
  }
  return masked;
}

export interface CheckedText { where: string; text: string; citationIds: readonly string[]; requireCitation: boolean; /** The section title, which can name the company a block is about. */ title?: string }

export function checkText({ where, text: raw, citationIds, requireCitation, title }: CheckedText, evidence: EvidenceIndex): AnswerIssue[] {
  const issues: AnswerIssue[] = [];
  const add = (kind: AnswerIssueKind, detail: string) => issues.push({ where, kind, detail });
  const written = maskNames(normaliseText(raw), evidence.names);
  if (!written.trim()) add('empty', 'no text');

  const facts: Fact[] = [];
  const passages: EvidencePassage[] = [];
  for (const id of citationIds) {
    const fact = evidence.facts.get(id);
    const passage = evidence.passages.get(id);
    if (fact) facts.push(fact);
    else if (passage) passages.push(passage);
    else add('unknown_citation', `cites "${id}", which is not in the evidence`);
  }
  if (requireCitation && facts.length + passages.length === 0) add('missing_citation', 'has no valid citation');

  // A passage is compared with the words as they stand.
  const text = facts.length && !passages.length ? readPlainly(written) : written;
  const sources = [...facts.map((f) => f.label), ...passages.map((p) => normaliseText(p.text))];
  const known = [...evidence.facts.values()];
  const companies = new Map([...known.flatMap((f) => (f.company ? [[f.company.id, f.company] as const] : [])), ...(evidence.companies ?? [])]);
  const companiesIn = companyFinder(companies.values());
  const matched: BindingCandidate[] = [];
  for (const n of extractNumbers(text)) {
    if (dateSupported(n, text, [...sources, ...passages.flatMap((p) => p.about ?? [])]) === true) continue;
    if (n.context !== 'value' && !isDayValue(n, text)) continue;
    if (appearsInCitedLabel(n, text, facts)) continue;
    const candidate = { n, facts: facts.filter((f) => matchesFact(n, f)), passageSentences: passages.flatMap((p) => sentencesWith(n, p.text).map((s) => ({ text: s, companyIds: p.companyIds }))) };
    if (n.isPoints && !candidate.facts.length && isCitedChange(n, text, facts, evidence.changes, companiesIn)) continue;
    if (candidate.facts.length + candidate.passageSentences.length > 0) matched.push(candidate);
    else add('unsupported_number', `"${n.raw}" is not in the cited evidence`);
  }
  const cited = [...facts.map((f) => ({ id: f.id, companyIds: f.company ? new Set([f.company.id]) : undefined, passage: '' })), ...passages.map((p) => ({ id: p.id, companyIds: p.companyIds, passage: normaliseText(p.text) }))];
  for (const detail of findCompanyProblems(text, title && normaliseText(title), cited, evidence.subject ?? null, companiesIn, (id) => companies.get(id)?.name ?? id)) add('wrong_company', detail);
  for (const { n, detail } of findBindingProblems(text, matched, known, companiesIn)) add('misattributed_number', `"${n.raw}" ${detail}`);
  // Uncited text (gaps, follow-ups) may name a period, for example to say that nothing was found for it.
  if (facts.length + passages.length > 0) {
    const dates = [...facts.map((f) => (/(?:19|20)\d\d/.test(f.label) ? f.label : `${f.label} ${f.asOf.slice(0, 10)}`)), ...passages.map((p) => normaliseText(`${p.text} ${p.about ?? ''}`))];
    // "Profit for FY2026 is not available" names a year no source can have. That sentence is tested against what we looked up.
    const dated = sentencesOf(text).filter((s) => missingProblem(s, facts, known, companiesIn) !== '').join('. ').replace(/(?<![\d.,₹$]|fy\s?)(?=20\d\d[-–/]\d\d(?!\d))/gi, 'FY');
    for (const y of unsupportedYears(dated, dates)) add('unsupported_number', `"${y}" is not a period the cited evidence mentions`);
  }
  if (requireCitation && cited.length) {
    const names = [...(evidence.names ?? []), ...[...companies.values()].map((c) => c.name)];
    // In a call "CFO" is a person, not cash from operations.
    const said = passages.some((p) => p.speaker) ? text.replace(/\bCFO\b/g, 'chief financial officer') : text;
    for (const p of findClaimProblems(said.replace(/[“”„″]/g, '"'), { facts, passages: passages.map((p) => normaliseText(`${p.text}\n${p.about ?? ''}`)), names, allFacts: known, companiesIn })) add(p.kind, p.detail);
  }
  if (requireCitation && evidence.aboutDocuments && passages.length && !facts.length) for (const detail of findCauseProblems(text, passages.map((p) => normaliseText(p.text)), [...(evidence.names ?? []), ...spokenNames(passages)])) add('unsupported_claim', detail);
  const spoken = passages.flatMap((p) => (p.speaker ? [{ text: normaliseText(p.text), speaker: p.speaker }] : []));
  if (requireCitation && spoken.length) for (const detail of findSpeakerProblems(text, spoken, [...evidence.passages.values()].flatMap((p) => p.speaker ?? []))) add('wrong_speaker', detail);
  for (const [words] of text.matchAll(NUMBER_WORDS)) {
    if (!passages.some((p) => quoteIsVerbatim(words, p.text))) add('unsupported_number', `"${words}" is not in the cited evidence`);
  }
  for (const quote of quotationsIn(raw)) {
    if (!passages.some((p) => quoteIsVerbatim(quote, p.text))) add('altered_quote', `"${quote.slice(0, 80)}" is not word for word in a cited passage`);
  }
  for (const label of new Set(findAdvisoryLanguage(written))) add('advisory_language', label);
  return issues;
}

const spokenNames = (passages: readonly EvidencePassage[]) => passages.flatMap((p) => p.speaker?.name ?? []);
export const HEADLINE = 'headline';
export const blockKey = (section: number, block: number) => `section ${section + 1}, block ${block + 1}`;

export function validateAnswer(answer: Answer, evidence: EvidenceIndex): AnswerValidation {
  const issues = [
    ...checkText({ where: HEADLINE, text: answer.headline, citationIds: answer.headlineCitationIds, requireCitation: true }, evidence),
    ...answer.sections.flatMap((section, s) => section.blocks.flatMap((block, b) =>
      checkText({ where: blockKey(s, b), text: block.text, citationIds: block.citationIds, requireCitation: true, title: section.title }, evidence))),
  ];
  if (!answer.sections.some((s) => s.blocks.length > 0)) issues.push({ where: 'answer', kind: 'empty', detail: 'no blocks' });
  return { ok: issues.length === 0, issues, validatorVersion: GROUNDING_VALIDATOR_VERSION };
}

/** Text the reader sees that carries no citation: titles, gaps, follow-ups. It may hold no numbers and no advice. */
export const isSafeUncited = (text: string, evidence: EvidenceIndex) =>
  text.trim().length > 0 && text.length <= 300 && checkText({ where: '', text, citationIds: [], requireCitation: false }, evidence).length === 0;

export interface TrimResult { answer: Answer; removed: number; kept: number; headlineReplaced: boolean }
export const NEUTRAL_HEADLINE = 'Here is what the sources support.';

/** Deletes whatever failed. It never rewrites a sentence: what remains is exactly what passed. */
export function trimAnswer(answer: Answer, evidence: EvidenceIndex): TrimResult {
  const { issues } = validateAnswer(answer, evidence);
  const failed = new Set(issues.map((i) => i.where));
  let removed = 0;
  const sections = answer.sections.map((section, s) => ({
    title: section.title,
    blocks: section.blocks.filter((_, b) => { const bad = failed.has(blockKey(s, b)); if (bad) removed += 1; return !bad; }),
  })).filter((s) => s.blocks.length > 0);
  const kept = sections.reduce((sum, s) => sum + s.blocks.length, 0);
  const headlineReplaced = failed.has(HEADLINE);
  const first = sections[0]?.blocks[0];
  const useFirst = headlineReplaced && first !== undefined && first.text.length <= 220;
  const gaps = [...answer.gaps];
  // One lost sentence of many needs no apology. When much is gone the reader should know why the answer is short.
  if (removed > 0 && removed >= kept) gaps.push(removed === 1 ? CODE_GAPS.removedOne : CODE_GAPS.removedMany);
  return {
    answer: {
      ...answer, sections, gaps,
      headline: headlineReplaced ? (useFirst ? first.text : NEUTRAL_HEADLINE) : answer.headline,
      headlineCitationIds: headlineReplaced ? (useFirst ? first.citationIds : []) : answer.headlineCitationIds,
    },
    removed, kept, headlineReplaced,
  };
}

/** We know few Hindi words for measures, so a question with some is not taken to be about the others only. */
const HINGLISH = /\b(?:hai|hain|ka|ki|ke|kya|kitn[aei]|kais[aei]|aur|tha|thi|the(?=\?)|mein|raha|rahi|nahi)\b/i;
/** "Revenue in Europe" is revenue by region. */
const PARTS_OF = /^(?:region|segment|split|breakdown|geograph|countr)/i, ASKS_PART = /\b(?:region|segment|division|countr|geograph)|\bin\s+(?!FY|Q\d)\p{Lu}\p{Ll}/u;
const general = (words: string) => new Set(words.split(' ').map(stem));
/** Words that ask for nothing by themselves. */
const LOOSE_WORDS = general('data detail details figure figures information number numbers history past recent latest filing filings report reports reported company companies value values about from with this that their quarter quarterly year years annual earlier older newest available ratio reason reasons cause causes explanation what which bank limited share');
/** A gap may name only things the question or the evidence already mentions, so it cannot introduce a new idea. It is shown only when it is about what was asked, and true. */
function cleanGap(gap: string, evidence: EvidenceIndex, question: string): string | null {
  if (isCodeGap(gap)) return gap;
  const span = spanOf(gap), subject = gapSubject(gap.replace(PERIOD, '').replace(/(?:\s*,|\s+(?:and|or))+(?=\s+(?:is|are)\b)/i, ''));
  if (!subject || !isSafeUncited(subject, evidence) || seriousWords(subject).length) return null;
  const terms = findTerms(subject), companiesIn = companyFinder(evidence.companies?.values() ?? []), who = new Set(companiesIn(subject).map((c) => c.id)), [clause] = clausesOf(gap, companiesIn);
  const known = new Set(`${question} ${[...(evidence.companies?.values() ?? [])].map((c) => c.name).join(' ')} ${[...evidence.facts.values()].map((f) => f.label).join(' ')} ${[...evidence.passages.values()].map((p) => p.text).join(' ')}`.toLowerCase().match(/\p{L}{3,}/gu)?.map(stem));
  const fresh = (subject.toLowerCase().match(/\p{L}{4,}/gu) ?? []).filter((w) => !known.has(stem(w)) && !GAP_WORDS.has(w));
  if (fresh.length > 1) return null;
  const quarter = span.type === 'QUARTER', extra = extraWords(subject, terms, companiesIn(subject));
  // Only a figure of exactly that takes it away: "Its net profit is not in the sources" beside the net profit.
  const facts = evidence.aboutDocuments ? [] : evidence.facts.values().toArray(), open = extra.length ? span.ends : span.ends.filter((e) => !clause || !holds(facts, clause, e));
  if (span.ends.length ? !clause || !open.length : clause && !extra.length && holds(facts, clause)) return null;
  if (question) {
    const asked = new Set(question.toLowerCase().match(/\p{L}{3,}/gu)?.map(stem)), topics = findTerms(question);
    const sameTopic = terms.some((t) => topics.some((q) => [...t.keys].some((k) => q.keys.has(k))));
    if (extra.some((w) => !asked.has(stem(w)) && !(PARTS_OF.test(w) && ASKS_PART.test(question))) || (terms.length > 0 && topics.length > 0 && !sameTopic && !HINGLISH.test(question)) || (!terms.length && !extra.length && !(quarter && QUARTER.test(question)) && !(who.size > 0 && ![...evidence.facts.values()].some((f) => f.value !== null && f.company && who.has(f.company.id))))) return null;
  }
  // Nobody asked for a year and we have none of them: one note without a year says it all.
  const ends = question && !evidence.aboutDocuments && !spanOf(question).ends.length && span.type === 'ANNUAL' && !extra.length && clause && !holds(facts, { ...clause, span: { type: null, ends: [] } }) ? [] : open;
  const whole = `${subject}${ends.length ? ` ${/^(?:for|in|of|from|during)\b/i.test(ends[0].text) ? '' : 'for '}${ends.map((e) => e.text).join(' and ')}` : ''}`;
  // A company keeps its capital letter.
  return companiesIn(subject)[0]?.start === 0 ? `Not in the sources we have: ${whole}.` : renderGap(whole);
}
/** The same thing missing for several years is one note: "for FY2024, FY2025 and FY2026". */
function joinPeriods(notes: string[]): string {
  const more = notes.slice(1).flatMap((n) => spanOf(n).ends.map((e) => e.text.replace(/^(?:for|in|of|from|during)\s+/i, '')));
  return more.length ? `${notes[0].replace(/\.$/, '')}${more.map((m, i) => (i === more.length - 1 ? ` and ${m}` : `, ${m}`)).join('')}.` : notes[0];
}
const subjectOf = (gap: string) => gap.replace(/^Not in the sources we have:\s*/, '').replace(/\.$/, ''), bare = (gap: string) => subjectOf(gap).replace(PERIOD, '');
/** What a gap names beside the measure and the company: "by region", "in rupees". */
function extraWords(subject: string, terms: readonly Spot[], companies: readonly Spot[]): string[] {
  const rest = [...terms, ...companies].sort((a, b) => b.start - a.start).reduce((t, x) => `${t.slice(0, x.start)} ${t.slice(x.end)}`, subject);
  return (rest.toLowerCase().match(/\p{L}{3,}/gu) ?? []).filter((w) => !LOOSE_WORDS.has(stem(w)) && !/^(?:the|for|and|its|any|not|each|other)$/.test(w));
}
interface Spot { start: number; end: number }
type Finder = ReturnType<typeof companyFinder>;
const extrasOf = (gap: string, companiesIn: Finder) => extraWords(bare(gap), findTerms(bare(gap)), companiesIn(bare(gap)));
/** A note about several things becomes one for each, so that each can be true or not by itself. */
const oneByOne = (gaps: readonly string[], companiesIn: Finder) => gaps.flatMap((g) => (!isCodeGap(g) && clausesOf(g, companiesIn).length > 1 ? notesIn(g, companiesIn) : [g]));
const GAP_WORDS = new Set('data detail details figure figures information split breakdown number numbers segment region regional quarterly yearly annual history past recent latest filing filings report reports company companies value values share price about from with this that their quarter year years earlier older available'.split(' '));

/** Whether a note names more than a measure of a company, such as "by region". */
export const asksForMore = (gap: string, companiesIn: (text: string) => Spot[]): boolean => extraWords(bare(gap), findTerms(bare(gap)), companiesIn(bare(gap))).length > 0;
/** Figures we do have of what a draft calls missing. Only what was asked for, for exactly that company and period. */
export function heldAfterAll(gaps: readonly string[], evidence: EvidenceIndex, question: string): Fact[] {
  if (evidence.aboutDocuments) return [];
  // Without any figure every note is kept that is about the question. Those are the ones to look at.
  const blind = { ...evidence, facts: new Map([...evidence.facts].map(([id, f]) => [id, { ...f, value: null }] as const)) }, companiesIn = companyFinder(evidence.companies?.values() ?? []);
  const have = [...evidence.facts.values()].filter((f) => f.value !== null && !f.derived && f.metricKeys?.length === 1 && f.periodEnd).sort((a, b) => b.periodEnd!.localeCompare(a.periodEnd!)), only = [...new Set(have.map((f) => f.company?.id))];
  return [...new Set(oneByOne(gaps, companiesIn).flatMap((g) => cleanGap(g, blind, question) ?? []).filter((g) => !isCodeGap(g) && !extrasOf(g, companiesIn).length).map(subjectOf).flatMap((note) => clausesOf(note, companiesIn).flatMap((c) => (c.who.length ? c.who.map((w) => w.id) : only.length === 1 ? only : []).flatMap((id) => {
    const mine = have.filter((f) => f.company?.id === id && c.key !== null && isIt(c, f));
    return c.span.ends.length ? mine : (mine.find((f) => c.span.type || f.periodType === 'ANNUAL') ?? mine[0] ?? []);
  }))))];
}

/** Cleans what carries no citation: titles from the list, gaps through the template, questions without accusations. */
export function cleanUncited(answer: Answer, evidence: EvidenceIndex, question = ''): Answer {
  const companiesIn = companyFinder(evidence.companies?.values() ?? []), missing = [answer.headline, ...answer.sections.flatMap((s) => s.blocks.map((b) => b.text))].flatMap(sentencesOf).filter((s) => /\b(?:is|are) not (?:available|in the sources)\b/.test(s));
  // Said in the answer already: the same measure, company and period, and whatever else was asked for, such as "by region".
  const said = (gap: string) => missing.some((s) => { const inIt = new Set(s.toLowerCase().match(/\p{L}{3,}/gu)?.map(stem)); return saysTheSame(gap, s, companiesIn) && extrasOf(gap, companiesIn).every((w) => inIt.has(stem(w))); });
  const cleaned = [...new Set(oneByOne(answer.gaps, companiesIn).flatMap((g) => cleanGap(g, evidence, question) ?? []))].filter((g) => isCodeGap(g) || !said(g));
  const kept = [...Map.groupBy(cleaned, (g) => (isCodeGap(g) ? g : `${spanOf(g).type === 'QUARTER'} ${bare(g).toLowerCase()}`)).values()].map(joinPeriods);
  const names = [...(evidence.companies?.values() ?? [])].map((c) => c.name);
  return {
    ...answer,
    sections: answer.sections.map((s) => ({ ...s, title: safeTitle(s.title, names) })),
    gaps: kept.slice(0, 5),
    followUps: answer.followUps.filter((f) => /\?\s*$/.test(f) && (f.match(new RegExp(HINGLISH.source, 'gi'))?.length ?? 0) < 2 && isSafeUncited(f, evidence) && !seriousWords(f).length).slice(0, 4),
  };
}

/** Sent back to the writer for its single repair attempt. */
export const describeIssues = (v: AnswerValidation) => v.issues.slice(0, 30).map((i) => `- ${i.where}: ${i.kind.replaceAll('_', ' ')}: ${i.detail}`).join('\n');
