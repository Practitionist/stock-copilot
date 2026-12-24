/** Pure text helpers for quoting a filing word for word. Every piece returned is an exact slice of the source. */
export interface Piece { text: string; from: number; to: number; /** A table row, stored with " | " between its cells. */ row: boolean }

/** A full stop after one of these does not end a sentence. */
const ABBREVIATION = /(?:\b(?:U\.S|U\.K|E\.U|Inc|Corp|Co|Ltd|No|Nos|Rs|vs|etc|e\.g|i\.e|Mr|Mrs|Ms|Dr|St|Jr|Sr|approx|Fig|Sec|Art|cf|p|pp)|\b[A-Z])\.$/;
const CLOSE = `["”’)\\]]*`;

/** Sentences and table rows in order, with their place in the text. */
export function pieces(text: string): Piece[] {
  const out: Piece[] = [];
  const push = (from: number, to: number, row: boolean) => {
    const raw = text.slice(from, to);
    const start = from + (raw.length - raw.trimStart().length);
    const end = to - (raw.length - raw.trimEnd().length);
    if (end > start) out.push({ text: text.slice(start, end), from: start, to: end, row });
  };
  let at = 0;
  for (const line of text.split('\n')) {
    const lineEnd = at + line.length;
    if (/\s\|\s/.test(line)) push(at, lineEnd, true);
    else {
      let from = at;
      for (const m of line.matchAll(new RegExp(`[.!?]${CLOSE}\\s+(?=[^\\p{Ll}])`, 'gu'))) {
        const end = at + m.index + m[0].trimEnd().length;
        if (ABBREVIATION.test(text.slice(from, at + m.index + 1))) continue;
        push(from, end, false);
        from = at + m.index + m[0].length;
      }
      push(from, lineEnd, false);
    }
    at = lineEnd + 1;
  }
  return out;
}

const CLASSES: [RegExp, string][] = [[/['‘’‛′]/, "['‘’‛′]"], [/["“”„″]/, '["“”„″]'], [/[-‐‑‒–—−]/, '[-‐‑‒–—−]']];
/** Where a quotation sits in the source, allowing only for spaces, letter case and the shape of quotes and dashes. */
export function locate(text: string, quote: string): { from: number; to: number } | null {
  const q = quote.replace(/^["'“”‘’.\s…]+|["'“”\s…]+$/g, '');
  if (!q) return null;
  const pattern = [...q.replace(/\s+/g, ' ')].map((ch) => (ch === ' ' ? '\\s+' : CLASSES.find(([p]) => p.test(ch))?.[1] ?? ch.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&'))).join('');
  const m = new RegExp(pattern, 'iu').exec(text);
  return m ? { from: m.index, to: m.index + m[0].length } : null;
}

const AROUND = 320;
/** The shown words with a little of what stands before and after them, cut only between sentences or rows. */
export function contextOf(text: string, spans: readonly { from: number; to: number }[]): string {
  if (!spans.length) return '';
  const first = Math.min(...spans.map((s) => s.from)), last = Math.max(...spans.map((s) => s.to));
  const all = pieces(text);
  const from = all.find((p) => p.from >= first - AROUND)?.from ?? first;
  const to = all.findLast((p) => p.to <= last + AROUND)?.to ?? last;
  return text.slice(Math.min(from, first), Math.max(to, last));
}
