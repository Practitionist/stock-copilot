/** What a printed page says around its sentences: running headers, and the unit of its amounts. Pure. */

const SIGN = String.raw`(?:₹|\x60|\b[CIHRDJK]\b|¢|\bRs\.?|\bINR\b|\bRupees\b)`;
const SIZE = String.raw`(?:[‘'’]?\s?000['’]?s?|[Tt]housands?|THOUSANDS?|[Ll]akhs?|LAKHS?|[Ll]acs?|[Cc]rores?|CRORES?|[Mm]illions?|MILLIONS?|[Bb]illions?|BILLIONS?)(?![\p{L}\d])`;
/** "(₹ in crores)", "Rs. in lakhs", "(Amount in ₹ '000)". Never "₹ 14 crore": that is an amount. Some fonts print the sign as a letter. A heading without a currency names none. */
const MARK = new RegExp(String.raw`(US\s?\$|\$|USD)\s*(?:[Ii]n\s+)?(${SIZE})|(?:\b(?:[Aa]mounts?|AMOUNTS?|[Ff]igures?)\s+(?:are\s+|is\s+)?(?:[Ii]n|IN)\s+(?<sign>${SIGN}?)\s*|${SIGN}\s*(?:[Ii]n|IN)\s+|[(\[]\s*${SIGN}\s*|₹\s*|\x60\s*|\b(?:Rs\.?|INR)\s+)(?:Indian\s+)?(${SIZE})`, 'gu');
/** Said once for all amounts of the page, sentences included. Without it a unit belongs to its own table. */
const FOR_ALL = /^[\s\S]{0,60}(?:\bunless\b|\bexcept\b)/i, ALL = /\ball (?:the )?(?:amounts?|figures)\b[\s\S]{0,30}$/i;
const NAMES: [RegExp, string][] = [[/000/, 'thousand'], [/^thousand/i, 'thousand'], [/^la(?:kh|c)/i, 'lakh'], [/^crore/i, 'crore'], [/^million/i, 'million'], [/^billion/i, 'billion']];

/**
 * The unit of an amount on this page. For a row of a table, the unit printed above it. For a sentence, only one that the page
 * gives for all its amounts, because a sentence between two tables in crore can speak of plain rupees. Null: not found.
 */
export function unitsOf(text: string): (row: string | null) => string | null {
  const marks = [...text.matchAll(MARK)].map((m) => {
    const size = (m[2] ?? m[4]).trim(), end = m.index + m[0].length;
    return { at: m.index, name: `${m[1] ? 'US$ ' : m.groups?.sign === '' ? '' : '₹ '}${NAMES.find(([r]) => r.test(size))![1]}`, all: FOR_ALL.test(text.slice(end, end + 100)) || ALL.test(text.slice(Math.max(0, m.index - 50), m.index)) };
  });
  const names = new Set(marks.map((m) => m.name)), all = new Set(marks.filter((m) => m.all).map((m) => m.name));
  return (row) => {
    if (all.size === 1 && names.size === 1) return [...all][0];
    if (row === null) return null;
    // The page still has the sign as its font gives it, so the row is found by its last words.
    const at = text.replace(/\s/g, ' ').indexOf(row.slice(-24)), above = at < 0 ? undefined : marks.findLast((m) => m.at < at);
    return above && (names.size === 1 || at - above.at < 600) ? above.name : null;
  };
}

/** A line with nothing but the unit. It belongs to the page and to no sentence. */
const ONLY_UNIT = /^[(\[]\s*(?:amounts? in |rs\.? |[^\s\d]{1,2} )?(?:in )?\W{0,3}(?:000s?|thousands?|lakhs?|lacs?|crores?|millions?)\b[^)\]]{0,90}[)\]]$/i;
/** Stands where a line was taken out. A quote may not run over it, or it would not be the words of the page. */
export const GONE = '\u2063';
const TOP = 8, BOTTOM = 4;
const SMALL = new Set('of the to and for on in a as at with ended year forming part under by'.split(' '));
interface Token { key: string; end: number; word: string }
const tokens = (line: string): Token[] => [...line.matchAll(/\d+|[^\s\d]+/g)].slice(0, 40).map((m) => ({ key: /\d/.test(m[0]) ? '#' : m[0].toLowerCase(), end: m.index + m[0].length, word: m[0] }));
/** A header is printed like a title. "In our opinion and" stands at the top of many pages too, and is a sentence. */
const title = (list: readonly Token[]): boolean => { const w = list.filter((t) => t.key !== '#' && /\p{L}/u.test(t.word) && !SMALL.has(t.key)); return w.length > 1 && w.filter((t) => /^[^\p{L}]*\p{Lu}/u.test(t.word)).length >= w.length * 0.75; };
const OPENS = /^(?:during|the|in|on|as|for|we|our|there|this|these|all|pursuant)\b/i;
const UNIT_LINE = /^\W*[₹`CIHRDJK]?\W*(?:Rs\.?\s)?in\s+(?:millions?|crores?|lakhs?)\b/i;

/**
 * Takes the running header and footer out of a page. They run into the first sentence, because a PDF has no word for them. A
 * header is the start of a line that stands near the edge of many pages, with other page numbers and dates counted as the same.
 */
export function furnitureOf(pages: ReadonlyMap<number, string>): (page: number, text: string) => string {
  const edge = (lines: readonly string[]) => new Set(lines.length <= TOP + BOTTOM ? lines : [...lines.slice(0, TOP), ...lines.slice(-BOTTOM)]);
  const linesOf = (text: string) => text.split('\n').map((l) => l.trim()).filter(Boolean), count = new Map<string, number>();
  const starts = (t: readonly Token[]) => { let key = ''; return t.map((x) => (key += `${x.key} `)); };
  // Counted once a page.
  for (const text of pages.values()) for (const key of new Set([...edge(linesOf(text))].flatMap((l) => starts(tokens(l))))) count.set(key, (count.get(key) ?? 0) + 1);
  const many = Math.max(6, pages.size * 0.02);
  const cut = (line: string): string => {
    let rest = line;
    for (let turn = 0; turn < 5; turn += 1) {
      const t = tokens(rest), keys = starts(t);
      let n = 2;
      if ((count.get(keys[n] ?? '') ?? 0) < many) return rest;
      // It ends where the lines part ways: "... Statements The" stands on few of the pages that have "... Statements".
      while (n + 1 < t.length && (count.get(keys[n + 1]) ?? 0) >= Math.max(many, (count.get(keys[n]) ?? 0) * 0.4)) n += 1;
      if (!title(t.slice(0, n + 1)) && !UNIT_LINE.test(rest)) return rest;
      const after = rest.slice(t[n].end).trim();
      // "During the year ended March 31, 2026, the RBI ..." and "Example Limited is ..." start sentences, on many pages too.
      if (after && (OPENS.test(rest) || /^[,(]/.test(after) || (n < 5 && /^\p{Ll}/u.test(after)))) return rest;
      rest = after;
    }
    return rest;
  };
  return (page, text) => {
    const outer = edge(linesOf(pages.get(page) ?? ''));
    return text.split('\n').map((l) => { const whole = l.trim(), rest = outer.has(whole) ? cut(whole) : whole; return rest === whole ? l : `${GONE}\n${rest}`; }).map((l) => (l.trim() && !ONLY_UNIT.test(l.trim()) ? l : GONE)).join('\n');
  };
}
