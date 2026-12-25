import { linesOf, type Word } from './layout.ts';

/** Covers and inserts put the printed number of a page a little off its place in the file. */
const MOST_FRONT_PAGES = 40;
/** How far from the first and the last line of a page its number can stand, in points. */
const EDGE = 40;
/** Could this be the number of the page? A sheet with two printed pages has about twice its place in the file. */
export const mayBePage = (text: string, page: number): boolean => /^\d{1,4}$/.test(text) && [page, page * 2].some((p) => Math.abs(Number(text) - p) <= MOST_FRONT_PAGES);

/** The number printed at the top or foot of each page asked for, when the other pages keep the same distance to it. One page alone could show any number. */
export function printedPages(pages: readonly { page: number; sheets: readonly (readonly Word[])[] }[], wanted: readonly number[]): Record<string, string> {
  const seen = pages.map((p) => ({ page: p.page, numbers: new Set(p.sheets.flatMap((words) => { const ys = words.map((w) => w.y), edge = [ys.reduce((a, b) => Math.min(a, b), Infinity), ys.reduce((a, b) => Math.max(a, b), -Infinity)]; const lines = linesOf(words.filter((w) => edge.some((y) => Math.abs(w.y - y) < EDGE))); return [...lines.slice(0, 2), ...lines.slice(-2)].flatMap((l) => l.words.map((w) => w.text)).filter((t) => mayBePage(t, p.page)).map(Number); })) }));
  const votes = [1, 2].flatMap((each) => { const count = new Map<number, number>(); for (const { page, numbers } of seen) for (const n of numbers) { const off = n - page * each; if (each === 1 || numbers.has(n + 1)) count.set(off, (count.get(off) ?? 0) + 1); } return [...count].map(([off, n]) => ({ each, off, n })); });
  const best = votes.sort((a, b) => b.n - a.n)[0];
  if (!best || best.n < 3 || best.n < seen.length / 2) return {};
  // Said only of a page that shows it. An insert in between can shift the numbers after it.
  const on = new Map(seen.map((s) => [s.page, s.numbers]));
  return Object.fromEntries([...new Set(wanted)].flatMap((page) => { const n = page * best.each + best.off, own = on.get(page); return own?.has(n) && (best.each === 1 || own.has(n + 1)) ? [[page, best.each === 2 ? `${n}-${n + 1}` : String(n)]] : []; }));
}
