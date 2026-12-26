/** Reads the figures and periods of one sentence of a company. Pure. When in doubt it says so: a wrong comparison is worse than none. */
import type { About, Due } from '../../../contracts/said.ts';
import { datesIn } from '../read/recognise.ts';

/** One way of writing signs and units, only for reading. What is shown is always the sentence as it stands. */
export const plain = (s: string): string => s.normalize('NFKC')
  .replace(/\(\s*[-–−]\s*\)\s*/g, '-').replace(/\(\s*\+\s*\)\s*/g, '+').replace(/[−]/g, '-')
  .replace(/\b(?:a\s+)?(?:minus|negative)\s+(?=\d|zero)/gi, '-').replace(/\b(?:a\s+)?(?:plus|positive)\s+(?=\d)/gi, '+').replace(/\bzero\b/gi, '0')
  .replace(/\s*\bper\s?cent\b/gi, '%').replace(/\s*\bpercent\b/gi, '%').replace(/\bbasis\s+points?\b/gi, 'bps').replace(/(\d)\s*[–—]\s*(?=[₹$\d])/g, '$1 to ');

export interface Measure { key: string; name: string; find: RegExp; /** What its figures are: a share, or money. Growth of money is a share too. */ unit: '%' | 'money' }
export const MEASURES: readonly Measure[] = [
  { key: 'nim', name: 'net interest margin', find: /\bnet\s+interest\s+margins?\b|\bNIMs?\b/i, unit: '%' },
  { key: 'credit_cost', name: 'credit cost', find: /\bcredit\s+costs?\b(?:\s+ratio)?/i, unit: '%' },
  { key: 'operating_margin', name: 'operating margin', find: /\b(?:operating|EBIT)\s+margins?\b/i, unit: '%' },
  { key: 'ebitda_margin', name: 'EBITDA margin', find: /\bEBITDA\s+margins?\b/i, unit: '%' },
  { key: 'gross_margin', name: 'gross margin', find: /\bgross\s+margins?\b/i, unit: '%' },
  { key: 'net_margin', name: 'net margin', find: /\bnet\s+(?:profit\s+)?margins?\b/i, unit: '%' },
  { key: 'margin', name: 'margin', find: /\bmargins?\b/i, unit: '%' },
  { key: 'capex', name: 'capital spending', find: /\bcapex\b|\bcapital\s+expenditure\b/i, unit: 'money' },
  { key: 'revenue', name: 'revenue', find: /\brevenues?\b|\bnet\s+sales\b|\bsales\b|\bturnover\b/i, unit: 'money' },
];
export const measureName = (key: string): string => MEASURES.find((m) => m.key === key)?.name ?? key;
/** A figure beside one of these is not a figure of ours. */
const OTHERS = /\b(?:net\s+income|net\s+profit|profits?|PAT|EPS|earnings|bookings?|TCV|cash\s+flows?|other\s+income|interest\s+income|EBITDA(?!\s+margin)|headcount|orders?|deposits|advances|loans|volumes?|dividend|tax|ETR)\b/gi;
export interface Spot { key: string; at: number; end: number }
export function subjects(t: string): Spot[] {
  const out: Spot[] = [];
  for (const m of MEASURES) for (const x of t.matchAll(new RegExp(m.find.source, 'gi'))) if (!out.some((o) => x.index < o.end && o.at < x.index + x[0].length)) out.push({ key: NOT_IT.test(t.slice(0, x.index)) ? '' : m.key, at: x.index, end: x.index + x[0].length });
  for (const x of t.matchAll(OTHERS)) if (!out.some((o) => x.index < o.end && o.at < x.index + x[0].length)) out.push({ key: '', at: x.index, end: x.index + x[0].length });
  return out.sort((a, b) => a.at - b.at);
}
/** "Cost of revenues", "as a percentage of our revenue": the word is there, the figure is another. */
const NOT_IT = /\b(?:costs?|percentage|per\s?cent|proportion|share|part|portion|%)\s+(?:of|to)\s+(?:our\s+|the\s+|its\s+)?(?:total\s+|net\s+|consolidated\s+)?(?:[\p{L}&]+\s+){0,4}$/iu;
export const before = (all: readonly Spot[], at: number): Spot | undefined => all.findLast((s) => s.end <= at);

/** Words that may stand before "revenue" without naming a part of the company. */
const LOOSE = new Set('our the its their total overall net gross reported quarterly annual full year company company’s company\'s s in for of and that this is was be a an with on to we expect non-gaap non gaap constant currency adjusted normalized normalised underlying organic operating said while now sequential quarter these those will maintain keep should'.split(' '));
const TIME = /\b(?:quarter|year|months?|period|fiscal|FY|Q[1-4]|terms|constant|half|january|february|march|april|may|june|july|august|september|october|november|december|20\d\d|\d+)\b/i;
/** Whose figure it is. "IT services" for "IT services revenue" and "revenue from our IT Services business segment". Empty when the company as a whole is meant or nothing is said. Null when it is a part we cannot name: such a figure is never compared. */
export function partOf(t: string, spot: Spot): string | null {
  const part = namedPart(t, spot);
  return ['', 'consolidated', 'standalone'].includes(part) && /\b(?:division|vertical|(?:the|this|that)\s+(?:business|segment)|new\s+businesses|subsidiar(?:y|ies)|before\s+consolidation|net\s+cash\s+(?:in|out)?flows)\b/i.test(t) ? null : part;
}
function namedPart(t: string, spot: Spot): string {
  const after = /^\s*(?:growth\s+|guidance\s+)?(?:from|for|in|of)\s+(?:our\s+|the\s+)?([\p{L}&][\p{L}\d& -]{1,40}?)\s+(?:business|segment|division|vertical|unit)\b/iu.exec(t.slice(spot.end));
  if (after) return after[1].toLowerCase().replace(/\s+(?:revenues?|sales)$/, '').trim();
  const from = /^\s*(?:growth\s+)?(?:from|in|of|for)\s+(?:the\s+|our\s+)?([\p{L}&][\p{L}& -]{1,40}?)(?=\s+(?:grew|grow|was|were|is|are|increas|declin|decreas|rose|fell|stood|to|by|at|will|for|in|of|expan|contract)\w*\b|[,.;(]|$)/iu.exec(t.slice(spot.end));
  if (from && !TIME.test(from[1]) && !/^(?:operations?|which|this|that|around|about|more|over|up)\b/i.test(from[1])) return from[1].toLowerCase().trim();
  const place = /^(?:in|across|from|within)\s+(?:the\s+)?([\p{L}&][\p{L}& -]{1,40}?),/iu.exec(t);
  if (place && spot.at > place[0].length && !TIME.test(place[1]) && !/^(?:terms|our|this|that|addition|summary|total|line|fact|all|short|general|particular|view)\b/i.test(place[1])) return place[1].toLowerCase().trim();
  const owner = /([\p{L}&]+)['’]s\s+(?:[\p{L}-]+\s+){0,2}$/u.exec(t.slice(0, spot.at));
  if (owner && !/^(?:company|bank|group|firm|today|year|quarter)$/i.test(owner[1])) return owner[1].toLowerCase();
  const words = t.slice(0, spot.at).split(/[,.;:()“”"]|\bthat\b|\d+\s/).at(-1)!.trim().split(/\s+/).slice(-5).filter(Boolean);
  const named: string[] = [];
  for (const w of words.reverse()) { const low = w.toLowerCase(); if (/^(?:segment|business|division|net|total|gross|overall)$/.test(low)) continue; if (LOOSE.has(low) || !/^[\p{L}&-]+$/u.test(w)) break; named.unshift(low); }
  return named.join(' ');
}
export const segmentIn = (t: string): string => (/\b(?:our|the)\s+([\p{L}&][\p{L}& -]{1,40}?)\s+(?:business\s+)?segment\b/iu.exec(t)?.[1] ?? '').toLowerCase();

const BASES: [RegExp, string][] = [[/\bconstant[-\s]+currenc(?:y|ies)|\bCC\b/, 'constant currency'], [/\breported\s+(?:currency|terms|basis)\b|\b(?:rupee|INR|dollar|USD)\s+terms\b/i, 'reported currency'], [/\borganic(?:ally)?\b|\blike[-\s]for[-\s]like\b/i, 'organic'], [/\badjust(?:ed|ing)\b|\bexcluding\b|\bnormali[sz]ed\b|\bunderlying\b|\bbefore\s+(?:exceptional|one)|\bone[-\s]offs?\b/i, 'adjusted'], [/\b(?:on|of|to)\s+(?:average\s+)?total\s+assets\b/i, 'on total assets'], [/\binterest[-\s]+earning\s+assets\b/i, 'on interest-earning assets']];
export const basisOf = (t: string): string => BASES.filter(([p]) => (p.flags.includes('i') ? p : new RegExp(p.source, p.source.includes('CC') ? '' : 'i')).test(t) || (p.source.includes('CC') && /constant[-\s]+currenc/i.test(t))).map(([, b]) => b).join(', ');

export const SEQUENTIAL = /\bsequential(?:ly)?\b|\bQoQ\b|\bquarter[-\s]*on[-\s]*quarter\b|\bquarter[-\s]over[-\s]quarter\b|\bover\s+(?:the\s+)?(?:last|previous|preceding)\s+quarter\b/i;
export const YEARLY = /\bYoY\b|\byear[-\s]*on[-\s]*year\b|\byear[-\s]over[-\s]year\b|\bover\s+the\s+(?:same|corresponding)\s+quarter\b|\ba\s+year\s+(?:ago|earlier)\b|\bover\s+(?:the\s+)?(?:last|previous)\s+year\b/i;
export const comparedWith = (t: string): About['on'] => { const [q, y] = [SEQUENTIAL.exec(t)?.index ?? Infinity, YEARLY.exec(t)?.index ?? Infinity]; return q === y ? 'UNKNOWN' : q < y ? 'QUARTER' : 'YEAR'; };

const SIZE: [RegExp, number][] = [[/^lakh\s+cr/i, 1e12], [/^cr/i, 1e7], [/^la/i, 1e5], [/^(?:million|mn)/i, 1e6], [/^(?:billion|bn)/i, 1e9]];
const UNIT = '(?:lakh\\s+crores?|crores?|cr\\b|lakhs?|million|mn\\b|billion|bn\\b)', CURRENCY = '(?:₹|US\\$|\\$|Rs\\.?|INR|USD)', DIGITS = '\\d[\\d,]*(?:\\.\\d+)?';
const PCT = `[+-]?${DIGITS}\\s*(?:%|bps)`, MONEY = `${CURRENCY}\\s?${DIGITS}\\s*${UNIT}`;
export interface Figure { value: number; /** The last digit that is printed is worth this much. */ step: number; unit: string; text: string }
/** "-1.5%", "50 bps", "₹300 crore". */
export function figure(written: string, unitFrom?: string): Figure | null {
  const m = new RegExp(`^(${CURRENCY})?\\s?([+-]?)(${DIGITS})\\s*(%|bps|${UNIT})?$`, 'i').exec(written.trim());
  if (!m) return null;
  const [, cur, sign, digits] = m, unit = m[4] ?? unitFrom;
  if (!unit) return null;
  const n = Number(digits.replace(/,/g, '')) * (sign === '-' ? -1 : 1), decimals = digits.split('.')[1]?.length ?? 0;
  if (/^(?:%|bps)$/i.test(unit)) { const by = unit === '%' ? 1 : 0.01; return { value: round(n * by), step: 10 ** -decimals * by, unit: '%', text: unit === '%' ? `${sign}${digits}%` : `${round(n * by)}%` }; }
  const currency = /₹|rs|inr/i.test(cur ?? '') ? '₹' : '$', size = SIZE.find(([p]) => p.test(unit))![1];
  return { value: round(n * size), step: 10 ** -decimals * size, unit: currency, text: `${currency}${digits} ${unit.toLowerCase()}` };
}
const round = (n: number) => Number(n.toPrecision(12));

export interface Range { low: number | null; high: number | null; single: boolean; step: number; unit: string; text: string; at: number; end: number }
/** The first range of a sentence, or a limit on one side, or one figure. */
export function rangeIn(written: string): Range | null {
  // "A sequential guidance of -2 to 0 in constant currency" can only mean per cent.
  const t = written.replace(/([+-]?\d+(?:\.\d+)?)\s+to\s+([+-]?\d+(?:\.\d+)?)(?=\s+in\s+constant)/i, '$1% to $2%');
  const num = `[+-]?${DIGITS}`;
  const two = new RegExp(`(between\\s+)?(${CURRENCY}?\\s?${num})\\s*(%|bps|${UNIT})?\\s*(?:(to|-)|and)\\s*(?:a\\s+)?(${CURRENCY}?\\s?${num})\\s*(%|bps|${UNIT})`, 'gi');
  for (const m of t.matchAll(two)) {
    if (!m[4] && !m[1]) continue;
    const cur = new RegExp(CURRENCY, 'i').exec(m[2])?.[0] ?? '', b = figure(`${new RegExp(CURRENCY, 'i').test(m[5]) ? '' : cur}${m[5].trim()} ${m[6]}`), a = figure(`${m[2].trim()} ${m[3] ?? m[6]}`);
    // Money without a currency, or a range that runs backwards, is something else.
    if (!a || !b || a.unit !== b.unit || a.value > b.value || (a.unit !== '%' && !cur)) continue;
    const start = m.index + m[0].search(/\S/);
    return { low: a.value, high: b.value, single: false, step: Math.max(a.step, b.step), unit: a.unit, text: `${a.text} to ${b.text}`, at: start, end: m.index + m[0].length };
  }
  const limit = new RegExp(`\\b(above|over|at\\s+least|more\\s+than|upwards\\s+of|below|under|less\\s+than|up\\s+to|at\\s+most)\\s+(${PCT}|${MONEY})`, 'i').exec(t);
  if (limit) { const f = figure(limit[2])!, floor = /above|over|least|more|upwards/i.test(limit[1]); return { low: floor ? f.value : null, high: floor ? null : f.value, single: false, step: f.step, unit: f.unit, text: `${limit[1].toLowerCase()} ${f.text}`, at: limit.index, end: limit.index + limit[0].length }; }
  const one = new RegExp(`\\b(?:of|at|around|about|be|to|near(?:ly)?|roughly|approximately)\\s+(${PCT}|${MONEY})`, 'i').exec(t);
  if (one) { const f = figure(one[1])!; return { low: f.value, high: f.value, single: true, step: f.step, unit: f.unit, text: f.text, at: one.index, end: one.index + one[0].length }; }
  return null;
}

const ORDINAL: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, first: 1, second: 2, third: 3, fourth: 4 };
const century = (s: string) => (s.length === 2 ? 2000 + Number(s) : Number(s));
export function quarterIn(t: string): { quarter: number; year: number | null } | null {
  const m = /\bQ([1-4])\b\s*(?:(?:of\s+)?(?:FY)?\s*['’]?\s*(20\d\d|\d\d)\b(?!\s?%))?|\b([1-4])Q\s*(?:FY)?\s*['’]?(\d\d)?\b|\bquarter\s+([1-4]|one|two|three|four)\b|\b(first|second|third|fourth)\s+quarter\b/i.exec(t);
  if (!m) return null;
  const q = m[1] ?? m[3] ?? m[5] ?? m[6], y = m[2] ?? m[4];
  return { quarter: ORDINAL[q.toLowerCase()] ?? Number(q), year: y ? century(y) : null };
}
/** FY27, FY2026-27. Not the year of a quarter. */
export const yearIn = (t: string): number | null => { const m = /(?<!Q[1-4]\s?['’]?\s?)\bFY\s?['’]?(20\d\d|\d\d)(?:\s?[-/]\s?(\d\d))?\b/i.exec(t); return m ? century(m[2] ?? m[1]) : null; };
export function dueIn(t: string): Due {
  const ending = /\b(?:quarter|year|months)\s+(?:ending|ended|to)\s+/i.exec(t), day = ending && datesIn(t.slice(ending.index + ending[0].length))[0];
  if (day && day.at < 6) return { kind: 'DATE', date: day.date };
  const q = quarterIn(t);
  if (q) return { kind: 'QUARTER', quarter: q.quarter, ...(q.year ? { year: q.year } : {}) };
  if (/\b(?:medium|long(?:er)?)[-\s]+term\b/i.test(t)) return { kind: 'NONE' };
  if (/\b(?:next|coming|following)\s+quarter\b/i.test(t)) return { kind: 'NEXT_QUARTER' };
  const y = yearIn(t);
  if (y) return { kind: 'YEAR', year: y };
  if (/\bnext\s+(?:financial\s+|fiscal\s+)?year\b/i.test(t)) return { kind: 'NEXT_YEAR' };
  if (/\bfull[-\s]+year\b|\b(?:this|current)\s+(?:financial\s+|fiscal\s+)?year\b|\bfor\s+the\s+(?:financial\s+|fiscal\s+)?year\b/i.test(t)) return { kind: 'THIS_YEAR' };
  return { kind: 'NONE' };
}
