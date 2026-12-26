/** Turns the lines a PDF gives into text a person would read: page headings gone, sentences whole. Pure. */
export interface PageLines { page: number; lines: string[]; /** Wider than high, as slides are. */ wide?: boolean }

const EDGE = { top: 8, bottom: 4 };
const same = (line: string) => line.toLowerCase().replace(/\d+/g, '#');
/** "Internal - General Use": how an office marks its files. On some pages only. */
const STAMP = /^(?:internal|public|confidential|restricted|classification)\b(?:\s*[-–:]\s*[\w ]{0,30})?$/i;
/** Lines at the top or bottom that nearly every page has. The first page keeps them, because they often name the company. */
export function withoutRepeats(pages: readonly PageLines[]): PageLines[] {
  if (pages.length < 4) return [...pages];
  const seen = new Map<string, number>();
  for (const { lines } of pages) for (const key of new Set([...lines.slice(0, EDGE.top), ...lines.slice(-EDGE.bottom)].map(same))) seen.set(key, (seen.get(key) ?? 0) + 1);
  const repeated = (line: string | undefined) => line !== undefined && (STAMP.test(line) || (seen.get(same(line)) ?? 0) >= Math.max(3, pages.length * 0.6));
  return pages.map((p, i) => {
    if (i === 0) return p;
    let from = 0, to = p.lines.length;
    while (from < EDGE.top && repeated(p.lines[from])) from += 1;
    while (to > from && p.lines.length - to < EDGE.bottom && repeated(p.lines[to - 1])) to -= 1;
    // A page with nothing else is a page, not a heading.
    return from < to ? { ...p, lines: p.lines.slice(from, to) } : p;
  });
}

const BULLET = /^(?:[•■▪●○◦‣✓➢*]|[-–—]\s|\(?(?:\d{1,2}|[a-z]|[ivx]{1,4})[.)]\s)/i;
const ENDS = /[.!?:;]["”’)\]]*$/;
/** A row of a table: mostly figures. */
const isRow = (line: string) => { const words = line.split(' '); return words.length >= 3 && words.filter((w) => /^[(₹$-]*\d[\d,.]*[%)x]*$|^[-–—]$/.test(w)).length >= words.length * 0.5; };
const goesOn = (line: string, next: string) => !ENDS.test(line) && !BULLET.test(next) && !isRow(line) && !isRow(next) && (/^\p{Ll}/u.test(next) || line.length >= 60);
/** A sentence that was cut by the width of the page becomes one line again. */
export function joinLines(lines: readonly string[]): string[] {
  const out: string[] = [];
  let last = '';
  for (const line of lines) {
    if (out.length && goesOn(last, line)) out[out.length - 1] += /\p{L}-$/u.test(last) ? line : ` ${line}`;
    else out.push(line);
    last = line;
  }
  return out;
}
