/** Orders the companies a search found. Pure, so the whole list of expected results is a fast test. */
export interface Searchable { id: string; symbol: string; name: string; country: string; coverage: boolean; phase: number; isin: string | null }

/** "J.P. Morgan" and "jp morgan" are one name, and so are "Larsen & Toubro" and "larsen and toubro". */
export const compact = (s: string): string => s.toLowerCase().normalize('NFKD').replace(/\band\b/g, '').replace(/[^\p{L}\p{N}]/gu, '');
const LEGAL = /(?:\s+|,)(?:ltd|limited|inc|incorporated|corp|corporation|plc|co|company|sa|ag|nv|se)\.?$/i;
/** "Apple Inc." becomes "apple". */
export function bare(name: string): string {
  let n = name.replace(/\s*[/\\].*$/, '').replace(/^the\s+/i, '').trim();
  for (let before = ''; before !== n;) { before = n; n = n.replace(LEGAL, '').replace(/[\s,.&]+$/, ''); }
  return compact(n);
}

/** Names people use that appear in neither the symbol nor the registered name. */
export const NICKNAMES: Readonly<Record<string, string>> = {
  sbi: 'NSE:SBIN', lt: 'NSE:LT', lnt: 'NSE:LT', ril: 'NSE:RELIANCE', hul: 'NSE:HINDUNILVR', hdfc: 'NSE:HDFCBANK', kotak: 'NSE:KOTAKBANK', icici: 'NSE:ICICIBANK', bob: 'NSE:BANKBARODA', maruti: 'NSE:MARUTI', airtel: 'NSE:BHARTIARTL', dmart: 'NSE:DMART', mm: 'NSE:M&M', bajaj: 'NSE:BAJFINANCE', zomato: 'NSE:ETERNAL',
  google: 'NASDAQ:GOOGL', facebook: 'NASDAQ:META', coke: 'NYSE:KO', pg: 'NYSE:PG', jnj: 'NYSE:JNJ',
};

/** Typing slips: a wrong, missing, extra or swapped letter counts as one. Stops early once it is over `max`. */
export function slips(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let twoBack: number[] = [], last = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= b.length; j += 1) {
      row[j] = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], twoBack[j - 2] + 1);
    }
    if (Math.min(...row) > max) return max + 1;
    [twoBack, last] = [last, row];
  }
  return last[b.length];
}
const allowed = (length: number) => (length < 4 ? 0 : length <= 5 ? 1 : length <= 10 ? 2 : 3);

const PREFERENCE = /-P[A-Z]?$/;
const NOT_A_COMPANY = /\bETFs?\b|\bmutual fund\b|\bfund\b|\btrust\b|\bacquisition corp/i;

/** Lower is better. Null when nothing about it matches. */
function tier(i: Searchable, q: string, symbol: string): number | null {
  if (i.symbol === symbol || i.isin === symbol || NICKNAMES[q] === i.id || compact(i.symbol) === q) return 0;
  const name = compact(i.name);
  if (bare(i.name) === q || name === q) return 1;
  if (name.startsWith(q)) return 2;
  if (i.symbol.startsWith(symbol) || compact(i.symbol).startsWith(q)) return 3;
  const words = i.name.split(/[^\p{L}\p{N}.&'’]+/u);
  if (words.some((_, k) => k > 0 && compact(words.slice(k).join(' ')).startsWith(q))) return 4;
  const max = allowed(q.length);
  if (max === 0) return null;
  const own = bare(i.name);
  let best = Math.min(slips(q, own, max), slips(q, compact(i.symbol), max));
  // The start of a longer name, and the start of each word in it.
  for (const from of [name, ...words.slice(1).map((_, k) => compact(words.slice(k + 1).join(' ')))]) for (const n of [q.length - 1, q.length, q.length + 1]) best = Math.min(best, slips(q, from.slice(0, n), max) + (from === name ? 0 : 0.5));
  return best <= max ? 5 + best : null;
}

/** `last` lists shares that stand for another listing we would rather show. */
export function rankMatches<T extends Searchable>(rows: readonly T[], query: string, symbol: string, last: readonly string[] = []): T[] {
  const q = compact(query);
  if (!q && !symbol) return [];
  const found = rows.flatMap((row) => { const t = tier(row, q || symbol.toLowerCase(), symbol); return t === null ? [] : [{ row, t }]; });
  // A guess at what was meant is only noise next to a name that starts with what was typed.
  const sure = found.some((f) => f.t <= 2);
  return found.filter((f) => !sure || f.t < 5)
    .sort((a, b) => {
      // An exact symbol or name is what was asked for. Below that, companies we hold figures for come first.
      const [x, y] = [a.row, b.row];
      const kind = (r: T) => (PREFERENCE.test(r.symbol) || last.includes(r.id) ? 2 : NOT_A_COMPANY.test(r.name) ? 1 : 0);
      const level = (t: number) => (t <= 1 ? t : t <= 2 ? 2 : t);
      return level(a.t) - level(b.t) || kind(x) - kind(y) || Number(y.coverage) - Number(x.coverage) || x.phase - y.phase || x.symbol.length - y.symbol.length || x.name.length - y.name.length || x.id.localeCompare(y.id);
    }).map(({ row }) => row);
}
