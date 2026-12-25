import { DOCUMENT_TYPE_NAMES, type DocumentType } from '../../../contracts/document.ts';
import type { PageLines } from './lines.ts';
import { speeches } from './speakers.ts';

/** Works out from its text what a document is. What it cannot see stays null, and the person can correct all of it. Pure. */
export interface Details { type: DocumentType; company: string | null; periodEnd: string | null; date: string | null }

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';
const DATES = [new RegExp(`\\b${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(20\\d\\d)\\b`, 'gi'), new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH},?\\s+(20\\d\\d)\\b`, 'gi'), /\b(\d{1,2})[./-](\d{1,2})[./-](20\d\d)\b/g];
const iso = (y: number, m: number, d: number): string | null => { const at = new Date(Date.UTC(y, m - 1, d)); return m >= 1 && m <= 12 && at.getUTCDate() === d ? at.toISOString().slice(0, 10) : null; };
const monthOf = (s: string) => MONTHS.indexOf(s.toLowerCase().slice(0, 3)) + 1;
/** Every full date in the order it is written. Figures only, 30.09.2026, are read the Indian way: day first. */
export function datesIn(text: string): { at: number; date: string }[] {
  const [a, b, c] = DATES;
  return [
    ...[...text.matchAll(a)].map((m) => ({ at: m.index, date: iso(+m[3], monthOf(m[1]), +m[2]) })), ...[...text.matchAll(b)].map((m) => ({ at: m.index, date: iso(+m[3], monthOf(m[2]), +m[1]) })), ...[...text.matchAll(c)].map((m) => ({ at: m.index, date: iso(+m[3], +m[2], +m[1]) })),
  ].filter((d): d is { at: number; date: string } => d.date !== null).sort((x, y) => x.at - y.at);
}

/** Named in filings of other companies: the exchanges they file with, their registrars and the firm that runs the call. */
const HELPER = /stock exchange|^bse\b|^nse\b|chorus ?call|kfin|link intime|mufg intime|cameo corporate|bigshare|depository|crisil|icra|care ratings|india ratings|researchbytes|securities limited|securities ltd|capital markets|broking/i;
const NAME = /((?:(?:\p{Lu}[\p{L}\d&.'’-]*|&|of|and|the)\s+){1,6})(limited|ltd\.?|inc\.?|corporation|plc)(?![\p{L}])/giu;
const LEADING = /^(?:(?:for|of|and|the|by|to|from|with|dear|sirs?|news|press|release|about|welcome|at|in|on|is|that|we|our)\s+)+/i;
const readable = (s: string) => (s === s.toUpperCase() ? s.toLowerCase().replace(/(?:^|[\s&-])\p{L}/gu, (c) => c.toUpperCase()).replace(/\b(Of|And)\b/g, (w) => w.toLowerCase()) : s);
/** The company whose full name comes up most on the first pages. */
function companyIn(pages: readonly PageLines[], most = 5): string | null {
  const found = new Map<string, { name: string; score: number }>();
  for (const [i, page] of pages.slice(0, most).entries()) for (const [n, line] of page.lines.entries()) for (const m of line.matchAll(NAME)) {
    // The pattern takes any letter case, so each word is looked at again: "supplied by a limited" is no name.
    const words = m[1].trim().split(/\s+/), from = words.findLastIndex((w) => !/^(?:\p{Lu}|&|of$|and$|\d)/u.test(w)) + 1;
    const name = words.slice(from).join(' ').replace(LEADING, '').replace(/^(?:&|of|and)\s+/i, '');
    if (!/^\p{Lu}/u.test(name) || HELPER.test(`${name} ${m[2]}`)) continue;
    const key = name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim(), full = `${readable(name)} ${/^l/i.test(m[2]) ? 'Limited' : readable(m[2])}`;
    const was = found.get(key);
    // A name in capitals is only used when it is never written otherwise.
    found.set(key, { name: was && name === name.toUpperCase() ? was.name : full, score: (was?.score ?? 0) + (i === 0 && n < 12 ? 3 : 1) });
  }
  // "Employees of Example Pumps" and, where a line breaks, "Pumps" are the same name. The one written more often is right.
  for (const [key, one] of found) for (const [other, longer] of found) if (other.endsWith(` ${key}`)) { if (longer.score >= one.score) { longer.score += one.score; one.score = 0; } else { one.score += longer.score; longer.score = 0; } }
  const best = [...found].sort((a, b) => b[1].score - a[1].score)[0];
  // The first pages of a printed report are often pictures.
  return best?.[1].score ? best[1].name.slice(0, 120) : most < 60 && pages.length > most ? companyIn(pages, 60) : null;
}

const INDIAN = /₹|\bRs\.?\s?\d|\bcrores?\b|\blakhs?\b|\bLimited\b|\bLtd\b|\bIndia\b/i;
const year = (s: string) => (s.length === 2 ? 2000 + Number(s) : Number(s));
/** The end of the period it is about. "Q2 FY27" is read with the Indian year, which ends in March, and only in an Indian document. */
function periodIn(text: string, type: DocumentType): string | null {
  const annual = type === 'ANNUAL_REPORT', near = (m: RegExpMatchArray) => { const d = datesIn(text.slice(m.index! + m[0].length, m.index! + m[0].length + 30))[0]; return d && d.at < 6 ? [{ at: m.index!, end: d.date }] : []; };
  const said = [...text.matchAll(annual ? /\byear\s+ended\s+(?:on\s+)?/gi : /\b(?:quarter|months|half[- ]year|period|year)\s+ended\s+(?:on\s+)?/gi)].flatMap(near);
  const quarters = !INDIAN.test(text) || annual ? [] : [...text.matchAll(/\bQ([1-4])\s*(?:[-,]\s*)?(?:(?:of\s+)?FY\s*['’]?\s*|['’]\s*|(?=20\d\d\s?[-–/]))(20\d\d|\d\d)(?:\s?[-–/]\s?(\d\d))?(?!\d)/gi)].map((m) => {
    const y = m[3] ? year(m[3]) : year(m[2]), q = Number(m[1]);
    return { at: m.index, end: [`${y - 1}-06-30`, `${y - 1}-09-30`, `${y - 1}-12-31`, `${y}-03-31`][q - 1] };
  });
  const years = !annual || !INDIAN.test(text) ? [] : [...text.matchAll(/\b(?:annual\s+(?:accounts\s+and\s+)?report|report)\s*(?:for\s+)?(?:FY\s*)?(20\d\d)\s?[-–/]\s?(?:20)?(\d\d)\b/gi)].map((m) => ({ at: m.index - 1000, end: `20${m[2]}-03-31` }));
  return [...said, ...quarters, ...years].sort((a, b) => a.at - b.at)[0]?.end ?? null;
}

function typeOf(pages: readonly PageLines[], opening: string): DocumentType {
  const wide = pages.filter((p) => p.wide).length > pages.length / 2;
  if (speeches(pages)) return 'TRANSCRIPT';
  const has = (p: RegExp) => pages.some((x) => x.lines.some((l) => p.test(l)));
  if (pages.length > 60 && (/annual\s+(?:integrated\s+)?report/i.test(opening) || has(/independent\s+auditor['’]?s['’]?\s+report/i))) return 'ANNUAL_REPORT';
  if (wide || /\b(?:investor|earnings|results|corporate)\s+presentation\b/i.test(pages[0]?.lines.join(' ') ?? '')) return 'PRESENTATION';
  return /\b(?:quarter|months|year|half[- ]year)\s+ended\b/i.test(opening) && /\bresults?\b|\bprofit\b/i.test(opening) ? 'QUARTERLY_REPORT' : 'OTHER';
}

const DAY = 86_400_000;
/** What a document is stands on short lines. A line made endless would only cost time. */
const LINE = 300;
export function recognise(given: readonly PageLines[], today: string): Details {
  const pages = given.map((p) => ({ ...p, lines: p.lines.map((l) => l.slice(0, LINE)) }));
  const opening = pages.slice(0, 5).flatMap((p) => p.lines).join('\n').slice(0, 20_000);
  const type = typeOf(pages, opening), periodEnd = periodIn(opening, type);
  // Published after the period it is about, and not in the future.
  const fits = ({ date }: { date: string }) => date !== periodEnd && Date.parse(date) <= Date.parse(today) + 2 * DAY && (!periodEnd || (date > periodEnd && Date.parse(date) - Date.parse(periodEnd) < 400 * DAY));
  const first = pages.slice(0, 2).flatMap((p) => p.lines).join('\n').slice(0, 6000);
  return { type, company: companyIn(pages), periodEnd, date: type === 'ANNUAL_REPORT' ? null : datesIn(first).find(fits)?.date ?? null };
}

const long = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
/** Null when too little is known to name it. */
export function titleFor(d: Details): string | null {
  if (!d.company || d.type === 'OTHER') return null;
  return `${d.company.replace(/\s+(?:Limited|Ltd\.?|Inc\.?|Corporation|PLC)$/i, '')} ${DOCUMENT_TYPE_NAMES[d.type].toLowerCase()}${d.periodEnd ? `, ${d.type === 'ANNUAL_REPORT' ? 'year' : 'period'} to ${long(d.periodEnd)}` : ''}`;
}
