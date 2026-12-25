import type { ReadUnit, ReportBasis, ReportStatement } from '../../../contracts/report.ts';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTHS_IN_FULL = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];
const MONTH = String.raw`(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)`;
const DAY = String.raw`(\d{1,2})\s*(?:st|nd|rd|th)?`;
const YEAR = String.raw`((?:19|20)\d\d)`;
const iso = (y: number, m: number, d: number) => { const date = new Date(Date.UTC(y, m, d)); return date.getUTCMonth() === m ? date.toISOString().slice(0, 10) : null; };
/** An opening balance on 1 April is the closing balance of 31 March. */
const closing = (y: number, m: number, d: number) => (d === 1 ? iso(y, m, 0) ?? new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10) : iso(y, m, d));
const month = (s: string) => MONTHS.indexOf(s.slice(0, 3).toLowerCase());

/** Every full date in a text, in order. */
export function datesIn(text: string): string[] {
  const t = text.replace(/[,.](?=\s|$)|,/g, ' ').replace(/\s+/g, ' ');
  const found: { at: number; end: string | null }[] = [
    ...[...t.matchAll(new RegExp(String.raw`\b${MONTH}\.?\s*${DAY}\s+${YEAR}\b`, 'gi'))].map((m) => ({ at: m.index, end: closing(Number(m[3]), month(m[1]), Number(m[2])) })),
    ...[...t.matchAll(new RegExp(String.raw`\b${DAY}[\s-]*${MONTH}[\s'’-]*(?:${YEAR}|(\d\d))\b`, 'gi'))].map((m) => ({ at: m.index, end: closing(Number(m[3] ?? 2000 + Number(m[4])), month(m[2]), Number(m[1])) })),
    ...[...text.matchAll(/\b(\d{1,2})[./-](\d{1,2})[./-]((?:19|20)\d\d)\b/g)].map((m) => ({ at: m.index, end: Number(m[2]) <= 12 ? closing(Number(m[3]), Number(m[2]) - 1, Number(m[1])) : null })),
  ];
  return [...new Set(found.sort((a, b) => a.at - b.at).flatMap((f) => f.end ?? []))];
}
export const namesMonth = (text: string): boolean => new RegExp(String.raw`\b${MONTH}\b`, 'i').test(text);
/** "31 March" or "March 31" without a year, as month and day. */
function dayAndMonth(text: string): { m: number; d: number } | null {
  const t = text.replace(/[,.]/g, ' ').replace(/\s+/g, ' ');
  const a = new RegExp(String.raw`\b${MONTH}\s*${DAY}(?!\d)`, 'i').exec(t), b = new RegExp(String.raw`\b${DAY}\s*${MONTH}\b`, 'i').exec(t);
  const [m, d] = a ? [month(a[1]), Number(a[2])] : b ? [month(b[2]), Number(b[1])] : [-1, 0];
  return m >= 0 && d >= 1 && d <= 31 ? { m, d } : null;
}
/** The day a column's year ended. `around` is the heading of the whole table, used only when the column shows a bare year. */
export function periodEnd(column: string, around: string): string | null {
  const [own] = datesIn(column);
  if (own) return own;
  // "2025-26" and "FY 2026" end in March unless the heading names another day.
  const span = /\b((?:19|20)\d\d)\s*[-–/]\s*((?:19|20)?\d\d)\b/.exec(column);
  const year = span ? Number(span[1]) + 1 : Number(/\b(?:19|20)\d\d\b/.exec(column)?.[0] ?? (/\bFY\s*'?(\d\d)\b/i.exec(column) ? 2000 + Number(/\bFY\s*'?(\d\d)\b/i.exec(column)![1]) : NaN));
  if (span && Number(span[2]) % 100 !== year % 100) return null;
  if (!Number.isFinite(year)) return null;
  const day = dayAndMonth(column) ?? dayAndMonth(around) ?? (span || /\bFY\b/i.test(column) ? { m: 2, d: 31 } : null);
  return day && closing(year, day.m, day.d);
}

const UNITS: [RegExp, number][] = [[/^(?:crores?|cr)$/, 1e7], [/^(?:lakhs?|lacs?)$/, 1e5], [/^(?:millions?|mn|mio)$/, 1e6], [/^(?:billions?|bn)$/, 1e9], [/^(?:thousands?|000s?|'000s?|’000s?|‘000s?)$/, 1e3]];
const RUPEE = String.raw`(?:₹|\`|rs\.?|inr|rupees?|indian\s+rupees?)`, DOLLAR = String.raw`(?:us\s*\$|usd|us\s+dollars?|\$)`;
const SCALE = String.raw`(crores?|cr|lakhs?|lacs?|millions?|mn|mio|billions?|bn|thousands?|['’‘]?000s?)`;
const UNIT = new RegExp(String.raw`(${RUPEE}|${DOLLAR})?\s*\.?\s*(?:\(|in\s+)?\s*(${RUPEE}|${DOLLAR})?\s*(?:in\s+)?${SCALE}(?![\w])(?:\s+omitted\b|\s+of\s+(${RUPEE}|${DOLLAR}))?`, 'gi');
const PLAIN_RUPEES = new RegExp(String.raw`(?:amounts?|figures?|all\s+amounts?)[^.\n]{0,30}\bin\s*(?:${RUPEE})(?!\s*\.?\s*(?:in\s+)?${SCALE})|\(\s*(?:in\s+)?(?:₹|\`|rs\.?)\s*\)`, 'i');

/** The unit a line of heading states. Several different ones on one line are not guessed between. */
export function unitIn(text: string): ReadUnit | null {
  const t = text.replace(/\s+/g, ' ');
  const found = [...t.matchAll(UNIT)].flatMap((m) => {
    const money = m[1] ?? m[2] ?? m[4];
    // "in crore" alone is a unit. "2 crore shares" is not.
    if (!money && !/omitted$/i.test(m[0]) && !/\bin\s+\S*$/i.test(t.slice(0, m.index + m[0].length)) && !/^\W*(?:in\s)/i.test(m[0])) return [];
    const factor = UNITS.find(([p]) => p.test(m[3].toLowerCase()))?.[1];
    return factor ? [{ text: m[0].replace(/^[\s(]+/, '').replace('`', '₹').trim(), factor, currency: money && /\$|usd|dollar/i.test(money) ? 'USD' as const : 'INR' as const }] : [];
  });
  if (new Set(found.map((f) => `${f.factor}${f.currency}`)).size > 1) return null;
  if (found[0]) return found[0];
  const plain = PLAIN_RUPEES.exec(t);
  return plain ? { text: plain[0].trim(), factor: 1, currency: 'INR' } : null;
}

const KINDS: [ReportStatement, RegExp][] = [
  ['balance', /\bbalance\s+sheet\b|\bstatements?\s+of\s+(?:financial\s+position|assets\s+and\s+liabilities)\b/i],
  ['income', /\b(?:statements?\s+of\s+)?profit\s*(?:and|&)\s*loss(?:\s+accounts?)?\b|\bincome\s+statements?\b|\bstatements?\s+of\s+income\b/i],
  ['cash', /\bcash\s*flows?\s+statements?\b|\bstatements?\s+of\s+cash\s*flows?\b/i],
];
const OTHER = /\bnotes?\b(?!\s*no)|changes\s+in\s+equity|segment|auditor|abridged|highlight|key\s+(?:ratio|figure)|overview|board['’]?s?\s+report|directors?['’]?\s+report|subsidiar|page\s+no|contents|reconciliation|basis\s+of\b|schedules?\s+(?:to|forming)|comprehensive\s+income\s+section/i;
const HEADING_WORDS = ['CONSOLIDATED', 'STANDALONE', 'SEPARATE', 'AUDITED', 'BALANCE', 'SHEET', 'SHEETS', 'STATEMENT', 'STATEMENTS', 'OF', 'PROFIT', 'AND', '&', 'LOSS', 'ACCOUNT', 'CASH', 'FLOW', 'FLOWS', 'CASHFLOW', 'CASHFLOWS', 'FINANCIAL', 'POSITION', 'INCOME', 'ASSETS', 'LIABILITIES', 'THE', 'FOR', 'YEAR', 'ENDED', 'AS', 'AT', 'ON', 'IN', ...MONTHS_IN_FULL];
/**
 * A heading in capitals with space between its letters comes out of a PDF as "B A L A N C E S H E E T" or "BA L A NCE SHEE T".
 * The words are put back only when every letter of the line belongs to a word that such headings are made of.
 */
export function closeUp(text: string): string {
  const t = text.trim();
  if (t.length > 140 || !/^[A-Z&\d\s,.()-]+$/.test(t) || !/(?:^|\s)[A-Z]{1,4}\s[A-Z]{1,4}(?:\s|$)/.test(t)) return text;
  const letters = t.replace(/\s+/g, '');
  // Shortest way through the letters: best[i] is how the first i of them split into words.
  const best: (string[] | null)[] = [[]];
  for (let i = 1; i <= letters.length; i += 1) {
    best[i] = null;
    const take = (word: string) => { const before = letters.endsWith(word, i) ? best[i - word.length] : null; if (before && (!best[i] || before.length + 1 < best[i]!.length)) best[i] = [...before, word]; };
    for (const w of HEADING_WORDS) if (w.length <= i) take(w);
    const figure = /[\d,.()-]+$/.exec(letters.slice(0, i))?.[0];
    if (figure) take(figure);
  }
  return best[letters.length]?.join(' ') ?? text;
}
/** Which statement a heading names. Null for a sentence that only mentions one. */
export function statementNamed(heading: string): ReportStatement | null {
  const text = closeUp(heading);
  if (text.length > 140 || OTHER.test(text) || /[a-z]{3,}\.\s+[A-Z]/.test(text)) return null;
  const kinds = KINDS.filter(([, p]) => p.test(text)).map(([k]) => k);
  if (kinds.length !== 1) return null;
  const rest = text.replace(KINDS.find(([k]) => k === kinds[0])![1], ' ').replace(new RegExp(MONTH, 'gi'), ' ').toLowerCase().match(/[a-z]{3,}/g) ?? [];
  const usual = /^(?:consolidated|standalone|separate|audited|statement|and|the|for|year|years|ended|ending|period|as|at|on|of|contd|continued|including|other|comprehensive|income|amounts?|all|rupees|inr|crores?|lakhs?|lacs?|millions?|thousands?|except|per|share|data|unless|otherwise|stated|limited|ltd|bank|company|group|its|subsidiaries|india|indian|part|form|note|restated|earnings|shares|number|notes?|annual|report|financial|statements|integrated|corporate)$/;
  return rest.filter((w) => !usual.test(w)).length <= 3 ? kinds[0] : null;
}
export function basisNamed(heading: string): ReportBasis | null {
  const text = closeUp(heading);
  const group = /\bconsolidated\b/i.test(text), alone = /\bstandalone\b|\bseparate\s+financial\b/i.test(text);
  return group === alone ? null : group ? 'CONSOLIDATED' : 'STANDALONE';
}
/** Accounts under international rules, printed by some companies next to the ones Indian law asks for. The figures differ. */
export function standardNamed(texts: readonly string[]): 'IFRS' | 'INDIAN' | null {
  if (texts.some((t) => /\bind[\s-]*as\b|\bindian\s+accounting\s+standards?\b/i.test(t))) return 'INDIAN';
  return texts.some((t) => /\bifrs\b|\binternational\s+financial\s+reporting\b/i.test(t)) ? 'IFRS' : null;
}
export const isRestated = (text: string): boolean => /\b(?:restated|regrouped|reclassified|recast)\b/i.test(text);
/** Quarters and half years would be read as years. */
export const isPartYear = (text: string): boolean => /\b(?:quarter|three\s+months|six\s+months|nine\s+months|half[\s-]*year)\b/i.test(text);
