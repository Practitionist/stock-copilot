import { statementNamed } from './read/headings.ts';

/** Pages worth reading closely, from the text the document was saved with. Most reports have hundreds of pages and about ten that matter. */
export const MAX_PAGES = 40;
const LETTERS = 12_000;
const TITLE = /balance\s+sheet|profit\s*(?:and|&)\s*loss|cash\s*flows?|statement\s+of\s+(?:income|assets)|income\s+statement/i;
const SIGNS = [
  /total\s+assets/i, /equity\s+and\s+liabilities|capital\s+and\s+liabilities|liabilities\s+and\s+equity/i, /share\s+capital/i, /other\s+equity|reserves\s+and\s+surplus/i, /trade\s+receivables/i, /revenue\s+from\s+operations|interest\s+earned/i, /other\s+income/i, /finance\s+costs?|interest\s+expended/i, /profit\s+before\s+tax|provisions\s+and\s+contingencies/i,
  /tax\s+expense|deferred\s+tax/i, /earnings?\s+per\s+(?:equity\s+)?share/i, /operating\s+activities/i, /investing\s+activities/i, /financing\s+activities/i, /cash\s+and\s+cash\s+equivalents\s+at/i, /total\s+(?:non-?\s?)?current\s+(?:assets|liabilities)/i, /comprehensive\s+income/i, /cash\s+and\s+balances\s+with\s+reserve\s+bank/i,
];
/** Any figure. A small company that reports in crore prints no commas. */
const FIGURE = /(?<![\d,.])\d[\d,]*(?:\.\d+)?(?![\d,])/g;

export interface PageOfText { page: number; text: string }
export function pagesToRead(pages: readonly PageOfText[]): number[] {
  const scored = pages.flatMap(({ page, text: whole }) => {
    const text = whole.slice(0, LETTERS), figures = text.match(FIGURE)?.length ?? 0;
    if (figures < 12) return [];
    const signs = SIGNS.filter((s) => s.test(text)).length;
    // A short line that names a statement counts most; a sentence about one hardly at all.
    const titled = text.split('\n').some((l) => TITLE.test(l) && statementNamed(l.trim()) !== null);
    const score = signs * 2 + (titled ? 6 : TITLE.test(text) ? 1 : 0) - (/\bnotes?\s+(?:to|forming)\b/i.test(text.slice(0, 300)) ? 5 : 0);
    return score >= 6 ? [{ page, score }] : [];
  });
  const last = Math.max(0, ...pages.map((p) => p.page));
  const best = scored.sort((a, b) => b.score - a.score || a.page - b.page).slice(0, MAX_PAGES).map((s) => s.page);
  // A statement can go on over the page without saying so.
  return [...new Set(best.flatMap((p) => [p, p + 1]))].filter((p) => p <= last).sort((a, b) => a - b);
}
