import type { Place } from '../../../contracts/report.ts';

/** What pdf.js says about one piece of text: `transform` puts it on the page, in PDF points from the bottom left. */
export interface TextItem { str: string; transform: number[]; width: number; height: number }
export interface PageText { page: number; items: readonly TextItem[] }

/** A word in reading position: turned upright, y growing downwards. `place` is where it is on the stored page. */
export interface Word { text: string; x0: number; x1: number; y: number; h: number; place: Place }
export interface Line { y: number; h: number; words: Word[] }
/** Longer than any heading or label. What comes after cannot make a pattern slow. */
const MOST_LETTERS = 400;
export const textOf = (words: readonly Word[]): string => words.map((w) => w.text).join(' ').slice(0, MOST_LETTERS);

export const placeAround = (words: readonly { place: Place }[]): Place[] => {
  const pages = [...new Set(words.map((w) => w.place.page))];
  return pages.map((page) => { const b = words.filter((w) => w.place.page === page).map((w) => w.place.box); return { page, box: [Math.min(...b.map((x) => x[0])), Math.min(...b.map((x) => x[1])), Math.max(...b.map((x) => x[2])), Math.max(...b.map((x) => x[3]))].map((n) => Math.round(n * 10) / 10) as Place['box'] }; });
};

type Turn = 0 | 90 | 180 | 270;
const turnOf = ([a, b]: readonly number[]): Turn => (((Math.round(Math.atan2(b, a) / (Math.PI / 2)) * 90) + 360) % 360) as Turn;
/** From page points to upright reading position for text that runs in direction `turn`. */
const upright = (x: number, y: number, turn: Turn): [number, number] => (turn === 0 ? [x, -y] : turn === 90 ? [y, x] : turn === 180 ? [-x, y] : [-y, -x]);

const readable = (items: readonly TextItem[]) => items.filter((i) => i.str.length <= MOST_LETTERS && i.str.trim() !== '' && i.transform.every(Number.isFinite) && Number.isFinite(i.width));
/** The directions text runs in, the one with most letters first. `side` has too few of them to be more than a title or a note. */
function turnsOf(shown: readonly TextItem[]): { turn: Turn; side: boolean }[] {
  const weight = new Map<Turn, number>();
  for (const i of shown) { const t = turnOf(i.transform); weight.set(t, (weight.get(t) ?? 0) + i.str.trim().length); }
  const all = [...weight.values()].reduce((a, b) => a + b, 0);
  return [...weight].sort((a, b) => b[1] - a[1]).map(([turn, n], i) => ({ turn, side: i > 0 && n < all * 0.2 }));
}
/** Lines that run across the direction of the page. Some reports print the title and the unit up the side of the table. */
export function sideTexts({ page, items }: PageText): string[] {
  const shown = readable(items);
  return turnsOf(shown).filter((t) => t.side).flatMap(({ turn }) => linesOf(piecesOf(page, shown.filter((i) => turnOf(i.transform) === turn), turn))).map((l) => textOf(l.words)).slice(0, MOST_SIDE_LINES);
}
const MOST_SIDE_LINES = 20;

/** Words of a page. Landscape tables are often printed sideways, so the direction most of the text runs in is taken as upright. */
export const wordsOf = (page: PageText): Word[] => sheetsOf(page).toSorted((a, b) => b.length - a.length)[0] ?? [];
/** One set of words for each direction that fills a good part of the page, from left to right: a sheet can hold an upright and a turned printed page. */
export function sheetsOf({ page, items }: PageText): Word[][] {
  const shown = readable(items), left = (words: readonly Word[]) => words.reduce((n, w) => n + w.place.box[0], 0) / (words.length || 1);
  return turnsOf(shown).filter((t) => !t.side).map(({ turn }) => linesOf(piecesOf(page, shown.filter((i) => turnOf(i.transform) === turn), turn)).flatMap((l) => l.words)).sort((a, b) => left(a) - left(b));
}
function piecesOf(page: number, items: readonly TextItem[], turn: Turn): Word[] {
  return items.flatMap((i): Word[] => {
    const [a, b, , , x, y] = i.transform;
    const size = Math.hypot(a, b) || i.height || 8;
    const along = [a / size, b / size];
    // One item can hold several words. Its width is shared out by the number of letters.
    const each = i.width / i.str.length;
    return [...i.str.matchAll(/\S+/g)].map((m) => {
      const from = m.index * each, to = (m.index + m[0].length) * each;
      const corners = [[x + along[0] * from, y + along[1] * from], [x + along[0] * to, y + along[1] * to]];
      const up = [-along[1] * size * 0.8, along[0] * size * 0.8], down = [along[1] * size * 0.2, -along[0] * size * 0.2];
      const all = corners.flatMap(([cx, cy]) => [[cx + up[0], cy + up[1]], [cx + down[0], cy + down[1]]]);
      const [x0, y0] = upright(corners[0][0], corners[0][1], turn), [x1] = upright(corners[1][0], corners[1][1], turn);
      return { text: m[0], x0, x1, y: y0, h: size, place: { page, box: [Math.min(...all.map((p) => p[0])), Math.min(...all.map((p) => p[1])), Math.max(...all.map((p) => p[0])), Math.max(...all.map((p) => p[1]))] } };
    });
  });
}

const glue = (a: Word, b: Word): Word => ({ text: a.text + b.text, x0: a.x0, x1: b.x1, y: a.y, h: Math.max(a.h, b.h), place: placeAround([a, b])[0] });
const inFigure = /^[\d,.()₹`–−-]+$/;
/** Puts back together a word or figure that was drawn in pieces: "1,23," and "456", or a bracket on its own. */
function rejoin(words: Word[]): Word[] {
  const out: Word[] = [];
  for (const w of words) {
    const last = out.at(-1);
    const gap = last ? w.x0 - last.x1 : Infinity;
    const size = Math.max(w.h, last?.h ?? 0);
    const figures = last && inFigure.test(last.text) && inFigure.test(w.text) && /\d/.test(last.text + w.text);
    const open = figures && (/^[(₹`]+$|[,.]$/.test(last.text) || /^[),.]/.test(w.text));
    // Two separate drawings of one word touch. Around brackets and after a comma a small space is allowed as well.
    if (last && (gap < size * 0.08 || (open && gap < size * 0.45))) out[out.length - 1] = glue(last, w);
    else out.push(w);
  }
  return out;
}

/** Groups words into lines. A figure set a little higher or lower than its label still belongs to it. */
export function linesOf(words: readonly Word[]): Line[] {
  const lines: Line[] = [];
  for (const w of [...words].sort((a, b) => a.y - b.y || a.x0 - b.x0)) {
    const line = lines.findLast((l) => Math.abs(l.y - w.y) <= 0.35 * Math.min(l.h, w.h) + 0.5);
    if (line) line.words.push(w); else lines.push({ y: w.y, h: w.h, words: [w] });
  }
  return lines.map((l) => ({ ...l, words: rejoin(l.words.sort((a, b) => a.x0 - b.x0)) })).sort((a, b) => a.y - b.y);
}

const FIGURE = /\d,\d{2,3}|^\(?\d+\.\d{2}\)?$/;
/** Begins with a word, perhaps after "(a)" or "IV.". */
export const startsWithWords = (l: Line): boolean => l.words.slice(0, 2).some((w) => /\p{L}{3,}/u.test(w.text));
/** Rows that start with words and end in a figure. */
const tableRows = (lines: readonly Line[]) => lines.filter((l) => l.words.length > 0 && startsWithWords(l) && l.words.some((w) => FIGURE.test(w.text))).length;
const MIN_ROWS = 4;
/** Of rows on the right without a name of their own: sums can stand there, but not every figure. */
const MOST_ORPHANS = 0.5;

/**
 * Two tables side by side, such as liabilities on the left and assets on the right, become two panels. A single table
 * is never cut: to the right of its labels there are figures, but no rows of their own.
 */
export function panelsOf(words: readonly Word[]): Line[][] {
  const lines = linesOf(words);
  if (!words.length) return [];
  const left = Math.min(...words.map((w) => w.x0)), width = Math.max(...words.map((w) => w.x1)) - left;
  let best: { x: number; crossing: Line[] } | null = null;
  for (let part = 0.35; part <= 0.651; part += 0.01) {
    const x = left + width * part;
    const crossing = lines.filter((l) => crosses(l, x));
    if (best && crossing.length >= best.crossing.length) continue;
    const right = side(lines, x, 'right'), rows = tableRows(right);
    // A cut through a table leaves figures without their labels on the right.
    const orphans = right.filter((l) => FIGURE.test(l.words[0].text)).length;
    const named = Math.min(rows, tableRows(side(lines, x, 'left')));
    if (named >= 2 && ((named >= MIN_ROWS && orphans <= rows * MOST_ORPHANS) || (orphans <= rows && headedTwice(lines, x)))) best = { x, crossing };
  }
  // Headings may run across the gap. Rows may not.
  if (!best || best.crossing.length > 6 || tableRows(best.crossing) > 0) return [lines];
  const { x, crossing } = best;
  const halves = lines.filter((l) => !crossing.includes(l));
  return (['left', 'right'] as const).map((s) => [...crossing, ...side(halves, x, s)].sort((a, b) => a.y - b.y));
}
/** The same column heads on both sides, "Particulars", "Notes" and the two dates, mean two tables, even when one of them is short. */
const headedTwice = (lines: readonly Line[], x: number) => lines.filter((l) => {
  const [a, b] = (['left', 'right'] as const).map((s) => side([l], x, s)[0]?.words ?? []);
  return a.length > 1 && textOf(a) === textOf(b) && !a.some((w) => FIGURE.test(w.text));
}).length >= 2;
/** A word across the line, or a sentence that goes on after it. */
const crosses = (l: Line, x: number) => l.words.some((w, i) => (w.x0 < x && w.x1 > x) || (w.x1 <= x && l.words[i + 1]?.x0 >= x && l.words[i + 1].x0 - w.x1 < l.h * 0.6));
const side = (lines: readonly Line[], x: number, s: 'left' | 'right'): Line[] => lines.flatMap((l) => { const words = l.words.filter((w) => (s === 'left' ? w.x1 <= x : w.x0 >= x)); return words.length ? [{ ...l, words }] : []; });
