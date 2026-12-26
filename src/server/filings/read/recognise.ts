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
/** Where it came from: the web site of the link and the name of the file. */
export interface Origin { site?: string | null; file?: string | null }
const NOT_NAMES = new Set('www ir investor investors static assets cdn media files corp corporate co com in org net bank gov uk us io ai'.split(' '));
/** "persistent" of www.persistent.com, "hdfc" of www.hdfc.bank.in. */
const siteWord = (site: string | null | undefined): string | null => site?.toLowerCase().split('.').filter((w) => w.length >= 3 && !NOT_NAMES.has(w)).at(-1)?.replace(/[^\p{L}\d]/gu, '') ?? null;
const letters = (s: string) => s.toLowerCase().replace(/[^\p{L}\d]+/gu, '');
/** "Persistent Systems" is on persistent.com, and "Tata Consultancy Services" on tcs.com. */
const fitsSite = (name: string, site: string) => letters(name).startsWith(site) || (site.length >= 5 && site.startsWith(letters(name)) && letters(name).length >= 5) || name.split(/\s+/).filter((w) => /^\p{Lu}/u.test(w)).map((w) => w[0]).join('').toLowerCase().startsWith(site);
const PROPER = /\p{Lu}[\p{L}\d&.'’-]*(?:\s+(?:&\s+)?\p{Lu}[\p{L}\d&.'’-]*){0,3}/gu;
/** A name without "Limited": how the owner of the site is written, or who claims the copyright at the foot of the pages. */
function shortNameIn(pages: readonly PageLines[], site: string | null): string | null {
  const count = new Map<string, number>(), add = (n: string) => count.set(n, (count.get(n) ?? 0) + 1);
  for (const page of pages) {
    const seen = new Set<string>();
    for (const line of page.lines) {
      for (const m of line.matchAll(/(?:©|\(c\)|copyright)\s*(?:20\d\d\s*)?(?:by\s+)?/gi)) { const n = new RegExp(`^${PROPER.source}`, 'u').exec(line.slice(m.index + m[0].length))?.[0]; if (n && letters(n).length > 3) seen.add(n.replace(/\.$/, '')); }
      if (site) for (const [n] of line.matchAll(PROPER)) { const words = n.split(/\s+/); for (let i = 1; i <= Math.min(3, words.length); i += 1) { const part = words.slice(0, i).join(' ').replace(/[.,'’]+$/, ''); if (letters(part).startsWith(site)) seen.add(part); } }
    }
    for (const n of seen) add(n);
  }
  const all = [...count].filter(([, n]) => n >= Math.max(3, pages.length * 0.2)).sort((a, b) => b[1] - a[1]), most = all[0]?.[1] ?? 0;
  // "Persistent" is part of "Persistent Systems". The longer one is the name when it is written nearly as often.
  return all.filter(([, n]) => n >= most * 0.5).sort((a, b) => b[0].length - a[0].length || b[1] - a[1])[0]?.[0] ?? null;
}
/** The company whose full name comes up most on the first pages. A name seen once, somewhere inside, may be anybody's: then none is given, and the person is asked. */
function companyIn(pages: readonly PageLines[], site: string | null, most = 5): string | null {
  const found = new Map<string, { name: string; score: number; pages: Set<number> }>();
  for (const [i, page] of pages.slice(0, most).entries()) for (const [n, line] of page.lines.entries()) for (const m of line.matchAll(NAME)) {
    // The pattern takes any letter case, so each word is looked at again: "supplied by a limited" is no name.
    const words = m[1].trim().split(/\s+/), from = words.findLastIndex((w) => !/^(?:\p{Lu}|&|of$|and$|\d)/u.test(w)) + 1;
    const name = words.slice(from).join(' ').replace(LEADING, '').replace(/^(?:&|of|and)\s+/i, '');
    if (!/^\p{Lu}/u.test(name) || HELPER.test(`${name} ${m[2]}`)) continue;
    const key = name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim(), full = `${readable(name)} ${/^l/i.test(m[2]) ? 'Limited' : readable(m[2])}`;
    const was = found.get(key);
    // A name in capitals is only used when it is never written otherwise.
    found.set(key, { name: was && name === name.toUpperCase() ? was.name : full, score: (was?.score ?? 0) + (i === 0 && n < 12 ? 3 : 1), pages: (was?.pages ?? new Set<number>()).add(i) });
  }
  // "Employees of Example Pumps" and, where a line breaks, "Pumps" are the same name. The one written more often is right.
  for (const [key, one] of found) for (const [other, longer] of found) if (other.endsWith(` ${key}`)) { const [to, off] = longer.score >= one.score ? [longer, one] : [one, longer]; to.score += off.score; off.score = 0; for (const p of off.pages) to.pages.add(p); }
  const ranked = [...found.values()].filter((f) => f.score).sort((a, b) => b.score - a.score), own = site ? ranked.find((f) => fitsSite(f.name, site)) : undefined;
  // On its first page, or on several pages. The site of the link settles it when it has a name of its own there.
  const best = own ?? ranked.find((f) => f.score >= 3 || f.pages.size >= 2), short = own ? null : shortNameIn(pages, site);
  // A name at the foot of every page is the owner's, and one full name inside is not.
  if (short && !(best && letters(best.name).startsWith(letters(short)))) return short.slice(0, 120);
  // The first pages of a printed report are often pictures.
  return best ? best.name.slice(0, 120) : most < 60 && pages.length > most ? companyIn(pages, site, 60) : null;
}

/** "Balance Sheet as at March 31, 2026": the date most of the accounts are drawn up to. */
function accountsTo(text: string): string | null {
  const count = new Map<string, number>();
  for (const m of text.matchAll(/\bas\s+(?:at|on)\s+/gi)) { const d = datesIn(text.slice(m.index + m[0].length, m.index + m[0].length + 24))[0]; if (d && d.at < 3) count.set(d.date, (count.get(d.date) ?? 0) + 1); }
  const most = Math.max(0, ...count.values());
  // The year before stands beside this one in every table.
  return most < 5 ? null : [...count].filter(([, n]) => n >= most * 0.4).map(([d]) => d).sort().at(-1) ?? null;
}
/** The auditor writes "To the Members of Example Pumps Limited". That is the company, whoever else a long report names. */
function addressedTo(pages: readonly PageLines[]): string | null {
  const found = new Map<string, { name: string; n: number }>();
  for (const { lines } of pages) for (const m of lines.join(' ').matchAll(/\bto\s+the\s+members\s+of\s+(?!the\b)((?:(?:\p{Lu}[\p{L}\d&.'’-]*|&|of|and)\s+){1,7})(limited|ltd)\b/giu)) {
    const name = `${readable(m[1].trim())} Limited`, key = name.toLowerCase(), was = found.get(key);
    if (/^\p{Lu}/u.test(name)) found.set(key, { name: was && m[1] === m[1].toUpperCase() ? was.name : name, n: (was?.n ?? 0) + 1 });
  }
  return [...found.values()].sort((a, b) => b.n - a.n)[0]?.name.slice(0, 120) ?? null;
}

const INDIAN = /₹|\bINR\b|\bRs\.?\s?\d|\bcrores?\b|\blakhs?\b|\bLimited\b|\bLtd\b|\bIndia\b/i;
const year = (s: string) => (s.length === 2 ? 2000 + Number(s) : Number(s));
const quarterEnd = (q: number, y: number) => [`${y - 1}-06-30`, `${y - 1}-09-30`, `${y - 1}-12-31`, `${y}-03-31`][q - 1];
/** "Q2 FY27", "Q2FY2026-27" and "FY27 Q2", with the Indian year, which ends in March. */
function quartersIn(text: string): { at: number; end: string }[] {
  const after = [...text.matchAll(/\bQ([1-4])\s*(?:[-,]\s*)?(?:(?:of\s+)?FY\s*['’]?\s*|['’]\s*|(?=20\d\d\s?[-–/]))(20\d\d|\d\d)(?:\s?[-–/]\s?(\d\d))?(?!\d)/gi)].map((m) => ({ at: m.index, end: quarterEnd(Number(m[1]), year(m[3] ?? m[2])) }));
  const before = [...text.matchAll(/\bFY\s*['’]?\s*(20\d\d|\d\d)(?:\s?[-–/]\s?(\d\d))?\s*[-,:]?\s*Q([1-4])(?!\s*FY)\b/gi)].map((m) => ({ at: m.index, end: quarterEnd(Number(m[3]), year(m[2] ?? m[1])) }));
  return [...after, ...before].sort((a, b) => a.at - b.at);
}
/** A deck repeats its own quarter on nearly every slide, beside older ones for comparison: the latest of those named most, and over by today. */
function repeatedQuarter(text: string, today: string): string | null {
  const count = new Map<string, number>();
  for (const { end } of quartersIn(text)) if (end <= today) count.set(end, (count.get(end) ?? 0) + 1);
  const most = Math.max(0, ...count.values());
  return most < 3 ? null : [...count].filter(([, n]) => n >= most * 0.6).map(([end]) => end).sort().at(-1) ?? null;
}
/** The end of the period it is about. "Q2 FY27" is read only in an Indian document. */
function periodIn(text: string, type: DocumentType): string | null {
  const annual = type === 'ANNUAL_REPORT', near = (m: RegExpMatchArray) => { const d = datesIn(text.slice(m.index! + m[0].length, m.index! + m[0].length + 30))[0]; return d && d.at < 6 ? [{ at: m.index!, end: d.date }] : []; };
  const said = [...text.matchAll(annual ? /\byear\s+ended\s+(?:on\s+)?/gi : /\b(?:quarter|months|half[- ]year|period|year)\s+ended\s+(?:on\s+)?/gi)].flatMap(near);
  const quarters = !INDIAN.test(text) || annual ? [] : quartersIn(text);
  const years = !annual || !INDIAN.test(text) ? [] : [...text.matchAll(/\b(?:annual\s+(?:accounts\s+and\s+)?report|report)\s*(?:for\s+)?(?:FY\s*)?(20\d\d)\s?[-–/]\s?(?:20)?(\d\d)\b/gi)].map((m) => ({ at: m.index - 1000, end: `20${m[2]}-03-31` }));
  return [...said, ...quarters, ...years].sort((a, b) => a.at - b.at)[0]?.end ?? null;
}

function typeOf(pages: readonly PageLines[], opening: string): DocumentType {
  const wide = pages.filter((p) => p.wide).length > pages.length / 2;
  if (speeches(pages)) return 'TRANSCRIPT';
  const has = (p: RegExp) => pages.some((x) => x.lines.some((l) => p.test(l)));
  if (pages.length > 40 && (/annual\s+(?:integrated\s+)?report/i.test(opening) || has(/independent\s+auditor['’]?s['’]?\s+report/i))) return 'ANNUAL_REPORT';
  if (wide || /\b(?:investor|earnings|results|corporate)\s+presentation\b/i.test(pages[0]?.lines.join(' ') ?? '')) return 'PRESENTATION';
  return /\b(?:quarter|months|year|half[- ]year)\s+ended\b/i.test(opening) && /\bresults?\b|\bprofit\b/i.test(opening) ? 'QUARTERLY_REPORT' : 'OTHER';
}

const DAY = 86_400_000;
/** What a document is stands on short lines. A line made endless would only cost time. */
const LINE = 300;
export function recognise(given: readonly PageLines[], today: string, origin: Origin = {}): Details {
  const pages = given.map((p) => ({ ...p, lines: p.lines.map((l) => l.slice(0, LINE)) }));
  const opening = pages.slice(0, 5).flatMap((p) => p.lines).join('\n').slice(0, 20_000);
  const type = typeOf(pages, opening), whole = pages.flatMap((p) => p.lines).join('\n');
  const named = type === 'ANNUAL_REPORT' || !INDIAN.test(whole) ? undefined : quartersIn((origin.file ?? '').replace(/[_-]+/g, ' ').replace(/(?<=\p{L})(?=q[1-4])/giu, ' ')).find((q) => q.end <= today)?.end;
  const periodEnd = (type === 'PRESENTATION' && INDIAN.test(whole) ? repeatedQuarter(whole, today) : null) ?? periodIn(opening, type) ?? named ?? (type === 'ANNUAL_REPORT' ? accountsTo(whole) : null);
  // Published after the period it is about, and not in the future.
  const fits = ({ date }: { date: string }) => date !== periodEnd && Date.parse(date) <= Date.parse(today) + 2 * DAY && (!periodEnd || (date > periodEnd && Date.parse(date) - Date.parse(periodEnd) < 400 * DAY));
  const first = pages.slice(0, 2).flatMap((p) => p.lines).join('\n').slice(0, 6000);
  return { type, company: (type === 'ANNUAL_REPORT' ? addressedTo(pages) : null) ?? companyIn(pages, siteWord(origin.site)), periodEnd, date: type === 'ANNUAL_REPORT' ? null : datesIn(first).find(fits)?.date ?? null };
}

const long = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
/** Null when too little is known to name it. */
export function titleFor(d: Details): string | null {
  if (!d.company || d.type === 'OTHER') return null;
  return `${d.company.replace(/\s+(?:Limited|Ltd\.?|Inc\.?|Corporation|PLC)$/i, '')} ${DOCUMENT_TYPE_NAMES[d.type].toLowerCase()}${d.periodEnd ? `, ${d.type === 'ANNUAL_REPORT' ? 'year' : 'period'} to ${long(d.periodEnd)}` : ''}`;
}
