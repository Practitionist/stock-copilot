import type { DocumentType } from '../../../contracts/document.ts';
import { SAID_VERSION, type About, type Due, type SaidIn } from '../../../contracts/said.ts';
import { pieces } from '../../ai/evidence/sentences.ts';
import { REMOVED_MARK, sanitiseDocument } from '../../ai/evidence/untrusted.ts';
import { datesIn } from '../read/recognise.ts';
import { speakerOf } from '../read/speakers.ts';
import { basisOf, before, comparedWith, dueIn, figure, partOf, plain, quarterIn, rangeIn, segmentIn, subjects, yearIn, MEASURES } from './words.ts';

/** Finds in one document what the company says will come, and what it reports. By rules, so nothing written in a document can steer it. Pure. */
interface Part { page: number | null; section: string | null; text: string }
type Place = SaidIn['remarks'][number];

const LOOKS_AHEAD = /\b(?:guid(?:e|es|ing|ance)|expect(?:s|ed|ing)?|target(?:s|ing|ed)?|aim(?:s|ing)?|outlook|confident\s+of|mission|aspir\w+|endeavou?r|goal|(?:should|will)\s+(?:be|maintain|keep)|plan(?:s|ning)?\s+to)\b/i;
/** A question, a denial, or a story about what was expected before. */
const NOT_A_TARGET = /\?["”’)]*$|\b(?:not|never|without)\s+(?:\w+\s+)?(?:guid|giv|expect|target|commit)|n['’]t\s+(?:\w+\s+)?(?:guid|giv|expect|target|commit)|\bhad\s+(?:\w+\s+){0,3}(?:guid|expect|said|target|given)|\b(?:last|previous|prior)\s+(?:quarter|year|time)[^.]{0,60}\b(?:guid|said|expect|target)|\b(?:was|were)\s+(?:guid|expect|target)|\bexpected\s+to\s+exceed\b|\bif\s+(?:we|you|it)\b/i;
/** Somebody else's forecast, or a figure of the whole trade. */
const OTHERS_SAY = /\baccording\s+to\b|\bNASSCOM\b|\bindustry\s+(?:body|report|is|revenue|growth|sales)\b|\b(?:sector|industry|market|economy|GDP)\s+(?:is|are|was|grew|will)\b|\brevenues?\s+(?:for|of)\s+the\s+[\w\s]*(?:sector|industry|market)\b/i;
/** "Growth was 1.1%, within our guidance range" looks back, although it says guidance. */
const looksAhead = (t: string): boolean => LOOKS_AHEAD.test(t) && !(/\b(?:was|were|stood|came\s+in|delivered|reported|grew|declined|achieved)\b/i.test(t) && !LOOKS_AHEAD.test(t.replace(/\bguid(?:ance|ed)\b/gi, '')));
const TRANSLATES = /^(?:this|which|it)\s+(?:translates?|implies|works?\s+out|means)\b/i;
const OTHER_PERIOD = /\b(?:nine|six|9|6)[-\s]months?\b|\bhalf[-\s]year\b|\bH[12]\b|\bfirst\s+half\b|\byear[-\s]to[-\s]date\b|\bYTD\b/i;
const FULL_YEAR = /\bfull[-\s]+year\b|\b(?:for|during|in)\s+the\s+(?:financial\s+|fiscal\s+)?year\b|\byear\s+ended\b/i;

const GROWTH = /\b(grew|grown|up|increas\w*|growth|rose|expan\w*|declin\w*|down|decreas\w*|de-?growth|fell|contract\w*|drop\w*)\b(?:\s+(?:by|of|was|at|a))*\s+(?:about\s+|around\s+|almost\s+)?([+-]?\d[\d,]*(?:\.\d+)?\s*(?:%|bps))|\b(flat(?:tish)?)\b/gi;
const FALLS = /^(?:declin|down|decreas|de-?growth|fell|contract|drop)/i;
const LEVEL = /\b(?:was|were|is|are|at|of|to|stood|came\s+in|stands|:)\s+(?:about\s+|around\s+|almost\s+)?((?:₹|US\$|\$|Rs\.?|INR|USD)?\s?-?\d[\d,]*(?:\.\d+)?\s*(?:%|bps|lakh\s+crores?|crores?|cr\b|lakhs?|million|mn\b|billion|bn\b))/gi;
const MOVES = /\b(?:expan|contract|increas|decreas|improv|declin|drop|grew|growth|rose|fell|up|down|reduc|gain)\w*(?:\s+(?:by|of|almost|about))*\s*$/i;

function reportedIn(t: string, place: Place, annual: boolean): SaidIn['reported'] {
  if (OTHER_PERIOD.test(t) || OTHERS_SAY.test(t)) return [];
  // Pages with columns give halves of sentences, and half a sentence can mean anything.
  if (annual && !(/^["“(]?\p{Lu}/u.test(t) && /[.!?]["”’)]*$/.test(t))) return [];
  const all = subjects(t), out: SaidIn['reported'] = [], named = yearIn(t);
  const add = (about: About, at: number, f: { value: number | null; step: number; unit: string; text: string }) => {
    const lead = t.slice(0, at), q = quarterIn(lead);
    // "Last quarter it was 14%" speaks of another quarter than the document does.
    if (/\b(?:last|previous|preceding|same)\s+(?:quarter|year|time)\b/i.test(lead)) return;
    const year = annual ? !q : FULL_YEAR.test(t) || (named !== null && !q);
    out.push({ ...place, about: year && about.on === 'UNKNOWN' ? { ...about, on: 'YEAR' } : about, period: year ? 'YEAR' : 'QUARTER', quarter: q?.quarter ?? null, year: named ?? q?.year ?? null, ...f });
  };

  const moves = [...t.matchAll(GROWTH)];
  for (const [i, m] of moves.entries()) {
    const subject = before(all, m.index);
    if (subject?.key !== 'revenue') continue;
    const clause = t.slice(m.index, moves[i + 1]?.index), lead = /(?:sequential|QoQ|YoY|(?:quarter|year)[-\s]*(?:on|over)[-\s]*(?:quarter|year))\s*$/i.exec(t.slice(0, m.index))?.[0] ?? '', whole = basisOf(t), here = basisOf(clause) || basisOf(t.slice(0, subject.end));
    const on = comparedWith(clause) !== 'UNKNOWN' ? comparedWith(clause) : comparedWith(lead), about: About = { measure: 'revenue', part: partOf(t, subject), on, basis: here || whole, basisUnsure: !here && whole !== '' };
    if (m[3]) { if (on !== 'UNKNOWN') add(about, m.index, { value: null, step: 0, unit: '%', text: 'flat' }); continue; }
    const f = figure(m[2])!, falls = FALLS.test(m[1]);
    add(about, m.index, { value: falls ? -Math.abs(f.value) : f.value, step: f.step, unit: '%', text: falls ? `-${f.text.replace(/^[+-]/, '')}` : f.text });
  }
  for (const subject of all.filter((s) => s.key)) {
    const next = all.find((s) => s.at > subject.at)?.at ?? t.length, kind = MEASURES.find((m) => m.key === subject.key)!.unit;
    const found = [...t.slice(subject.end, next).matchAll(LEVEL)].filter((m) => !MOVES.test(t.slice(0, subject.end + m.index + m[0].length - m[1].length)) || /\bto\s/.test(m[0]));
    const first = found.map((m) => ({ m, f: figure(m[1].trim()) })).find((x) => x.f && (kind === '%') === (x.f.unit === '%'));
    if (!first?.f) continue;
    const at = subject.end + first.m.index, rest = t.slice(at + first.m[0].length), part = partOf(t, subject);
    // Two margins on two bases stand in one sentence: each keeps the words that follow it.
    const more = kind === '%' ? [...rest.matchAll(/(?:,|\band)\s+(?:at\s+)?(\d[\d,]*(?:\.\d+)?\s*%)\s+((?:based\s+)?on\s[^,.;]+)/gi)] : [];
    const own = more.length ? rest.slice(0, more[0].index) : rest;
    // "$2.61 billion, up 0.6% in constant currency": the words belong to the growth, not to the amount.
    const basis = basisOf(kind === 'money' ? `${t.slice(0, at)} ${own.split(/[,;]/)[0]} ${/\b(?:adjusted|excluding|organic)\b/i.exec(own)?.[0] ?? ''}` : `${t.slice(0, at)} ${own}`);
    add({ measure: subject.key, part, on: 'LEVEL', basis, basisUnsure: false }, at, first.f);
    for (const x of more) { const f = figure(x[1]); if (f && basisOf(x[2])) add({ measure: subject.key, part, on: 'LEVEL', basis: basisOf(x[2]), basisUnsure: false }, at, f); }
  }
  return out;
}

interface Line { text: string; t: string; place: Place }
type Target = SaidIn['targets'][number];
function targetIn(line: Line, prev: Line | undefined, next: Line | undefined, earlier: readonly Line[]): Target | null {
  const { t, place } = line;
  if (!looksAhead(t) && !TRANSLATES.test(t) || NOT_A_TARGET.test(t) || OTHERS_SAY.test(t)) return null;
  const range = rangeIn(t);
  if (!range || /^\s*of\s+(?:our\s+|the\s+)?(?:total\s+)?(?:revenues?|sales)\b/i.test(t.slice(range.end))) return null;
  // Said as a pair: "revenue of $2.6 to $2.7 billion. This translates to growth of 0% to 2% in constant currency."
  const pair = TRANSLATES.test(t) ? prev : next && TRANSLATES.test(next.t) && rangeIn(next.t) ? next : undefined, both = pair ? [t, pair.t] : [t];
  const all = subjects(t), growth = range.unit === '%' && /\b(?:growth|guidance|grow)\b/i.test(t);
  let measure = (before(all, range.at) ?? all.find((s) => s.at >= range.end))?.key ?? null;
  if (measure === null && pair) measure = subjects(pair.t).find((s) => s.key)?.key ?? null;
  // Constant currency is a way of stating revenue. Nothing else is guided in it.
  if (measure === null && both.some((x) => /constant[-\s]+currency/i.test(x)) && both.some((x) => /\b(?:growth|guidance)\b/i.test(x))) measure = 'revenue';
  // "The narrow band we talked about, 17% to 17.5%": what it is a band of was said just before. Without a date nothing is ever judged by it.
  if (measure === null && range.unit === '%' && dueIn(t).kind === 'NONE' && /\bband\b|\brange\b/i.test(t) && earlier.slice(-6).some((l) => /\bmargins?\b/i.test(l.t))) measure = 'margin';
  if (!measure) return null;
  const kind = MEASURES.find((m) => m.key === measure)!.unit, asGrowth = range.unit === '%' && kind === 'money';
  if (range.unit === '%' ? asGrowth && (measure !== 'revenue' || !(growth || pair)) && !/\bgrow/i.test(t) : kind === '%') return null;
  const spot = all.find((s) => s.key === measure), pairSpot = pair && subjects(pair.t).find((s) => s.key === measure);
  const named = spot ? partOf(t, spot) : '';
  const part = named === null ? null : named || segmentIn(t) || (pair ? (pairSpot && partOf(pair.t, pairSpot)) || segmentIn(pair.t) : '');
  let due: Due = dueIn(t);
  if (due.kind === 'NONE' && pair) due = dueIn(pair.t);
  if (due.kind === 'NONE' && prev && /\boutlook\b/i.test(prev.t)) due = dueIn(prev.t);
  const on = !asGrowth ? 'LEVEL' as const : comparedWith(t) !== 'UNKNOWN' ? comparedWith(t) : ['YEAR', 'THIS_YEAR', 'NEXT_YEAR'].includes(due.kind) ? 'YEAR' as const : 'UNKNOWN' as const;
  // Growth on the quarter before can only be about the quarter that comes next.
  if (due.kind === 'NONE' && !/\b(?:medium|long(?:er)?)[-\s]+term\b/i.test(t) && both.some((x) => comparedWith(x) === 'QUARTER')) due = { kind: 'NEXT_QUARTER' };
  return { ...place, about: { measure, part, on, basis: both.map(basisOf).find(Boolean) ?? '', basisUnsure: false }, due, low: range.low, high: range.high, single: range.single, step: range.step, unit: range.unit, text: range.text };
}

const DIRECTION = /\b(?:we\s+will|we\s+aim|endeavou?r|we\s+want|focus(?:ed)?\s+on|work(?:ing)?\s+towards|continue\s+to)\b[^.]*\b(?:improv|expan|maintain|increas|reduc|grow|bring\s+down|sustain|protect)\w*/i;
const EVENT = /\b(?:will|(?:is|are)\s+(?:expected|scheduled|planned|on\s+track)\s+to|expects?\s+to|plans?\s+to)\s+(?:\w+\s+){0,3}?(?:start|begin|commence|commission|complet|launch|open|go\s+live|close|be\s+(?:commission|complet|operational|ready))\w*/i;
const GENERAL = /^(?:the|our|this|that|these|and|with|from|company|business|quarter|year|project|which|also|new|first|second|phase|work|transaction|process|management|expect|thing|here|there|they|we)$/i;
/** What an event is about: the words before "will start". Its later mentions need the same words. */
export const eventWords = (t: string): string[] => [...new Set((t.slice(0, EVENT.exec(t)?.index ?? 0).split(/[,;:]/).at(-1)!.split(/\b(?:that|which|who)\b/)[0].match(/\p{L}[\p{L}-]{3,}/gu) ?? []).filter((w) => !GENERAL.test(w)).map((w) => w.toLowerCase()))].slice(-3);

const linesOf = (type: DocumentType, parts: readonly Part[]): Line[][] => parts.map((part) => {
  const speaker = speakerOf(part.section);
  // In a call only the management speaks for the company. An unknown speaker does not.
  if (type === 'TRANSCRIPT' && speaker?.role !== 'management') return [];
  return pieces(sanitiseDocument(part.text).text).filter((p) => !p.row && p.text.length >= 20 && p.text.length <= 500 && !p.text.includes(REMOVED_MARK)).map((p) => ({ text: p.text, t: plain(p.text), place: { page: part.page, who: speaker?.name ?? null, quote: p.text } }));
});

/** What the range does not hold, such as a purchase not yet closed. The figure reported later often does. */
const LEAVES_OUT = /\b(?:guidance|outlook|guided\s+range)\b[^.?]{0,60}\b(?:(?:do(?:es)?|did|has|have|is|are)\s*(?:not|n['’]t)\b[^.?]{0,25}\b(?:includ|factor|consider|assum|captur|reflect|account)|exclud|without\b|net\s+of\b)|\b(?:not|n['’]t|exclud\w*)\b[^.?]{0,60}\b(?:in|from)\s+(?:our|the|this|that)\s+(?:[\w-]+\s+){0,3}(?:guidance|outlook)\b/i;
export function readSaid(type: DocumentType, parts: readonly Part[]): SaidIn {
  const out: SaidIn = { v: SAID_VERSION, targets: [], reported: [], directions: [], events: [], remarks: [], leavesOut: [] };
  const seen = new Set<string>();
  for (const lines of linesOf(type, parts)) for (const [i, line] of lines.entries()) {
    // Passages overlap a little, so a sentence can come twice.
    const key = `${line.place.page}|${line.place.who}|${line.text}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const { t, place } = line, brief = type !== 'ANNUAL_REPORT', target = targetIn(line, lines[i - 1], lines[i + 1], lines.slice(0, i));
    if (LEAVES_OUT.test(t)) out.leavesOut.push(place);
    if (target) { out.targets.push(target); continue; }
    if (LEAVES_OUT.test(t)) continue;
    const about = subjects(t).find((s) => s.key);
    // "This is well within our guided range": the company's own view. Shown as its words, and never taken for our result.
    if (!/\d/.test(t) && /\b(?:within|above|below|ahead\s+of|exceed\w*|(?:upper|lower|top|bottom)\s+end)\b[^.]{0,40}\bguid(?:ance|ed)\b/i.test(t) && !looksAhead(t)) { out.remarks.push(place); continue; }
    if (/\bguid(?:ance|ed)\b/i.test(t) && /\b(?:last|previous)\s+quarter\b|\bactual\b|\bhad\b/i.test(t)) { out.remarks.push(place); continue; }
    if (/\?["”’)]*$/.test(t)) continue;
    // Only a date after "will start", or one that opens the sentence, says when.
    const when = `${/^(?:by|in|from)\s[^,]{3,30},/i.exec(t)?.[0] ?? ''} ${t.slice(EVENT.exec(t)?.index ?? 0)}`, day = datesIn(when)[0] ?? monthIn(when), due = day ? { kind: 'DATE' as const, date: day.date } : dueIn(when);
    // A yearly report is full of notices and warnings that look ahead. Only its figures are taken.
    if (brief && EVENT.test(t) && !NOT_A_TARGET.test(t) && ['DATE', 'QUARTER'].includes(due.kind) && eventWords(t).length) { out.events.push({ ...place, due, words: eventWords(t) }); continue; }
    if (!looksAhead(t)) out.reported.push(...reportedIn(t, place, type === 'ANNUAL_REPORT'));
    if (brief && about && !/\d/.test(t) && t.length >= 45 && DIRECTION.test(t) && !NOT_A_TARGET.test(t)) out.directions.push({ ...place, measure: about.key });
  }
  // A long report would fill the row. What matters stands early.
  return { ...out, targets: out.targets.slice(0, 40), reported: out.reported.slice(0, 120), directions: out.directions.slice(0, 6), events: out.events.slice(0, 20), remarks: out.remarks.slice(0, 6), leavesOut: out.leavesOut.slice(0, 4) };
}
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
/** "In March 2027" ends with that month. */
function monthIn(t: string): { date: string } | null {
  const m = new RegExp(`\\b(${MONTHS.join('|')})\\s+(20\\d\\d)\\b`, 'i').exec(t);
  return m && { date: new Date(Date.UTC(Number(m[2]), MONTHS.indexOf(m[1].toLowerCase()) + 1, 0)).toISOString().slice(0, 10) };
}
/** Sentences of the company with all of these words, for finding an event again. */
export const mentionsOf = (type: DocumentType, parts: readonly Part[], words: readonly string[]): Place[] => [...new Map(linesOf(type, parts).flat().filter((l) => words.every((w) => l.text.toLowerCase().includes(w)) && !/\?["”’)]*$/.test(l.text)).map((l) => [l.text, l.place])).values()];
