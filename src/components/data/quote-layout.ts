export interface TextBlock { kind: 'text'; segments: { text: string; marked: boolean }[] }
export interface TableBlock { kind: 'table'; /** Column headings, the first one empty when the filing leaves it so. Null when they do not line up with the rows. */ head: string[] | null; rows: { cells: string[]; marked: boolean }[] }
export type QuoteBlock = TextBlock | TableBlock;

const cellsOf = (line: string) => line.split(/\s*\|\s*/).filter(Boolean);
const isYear = (cell: string) => /^(?:fy\s?)?(?:19|20)\d\d$/i.test(cell);

function table(rows: { cells: string[]; marked: boolean }[]): QuoteBlock[] {
  const [first, ...rest] = rows;
  const width = Math.max(0, ...rest.map((r) => r.cells.length));
  const heading = rest.length > 0 && first.cells.some(isYear) && (first.cells.length === width - 1 || (first.cells.length === width && !isYear(first.cells[0])));
  // A heading one cell short belongs over the numbers, not over the row names.
  return heading ? [{ kind: 'table', head: first.cells.length === width ? first.cells : ['', ...first.cells], rows: rest }] : [{ kind: 'table', head: null, rows }];
}

/** Lays a stored passage out as paragraphs and tables, with some of its words highlighted. No word is changed or left out. */
export function layoutQuote(text: string, marks: readonly string[] = []): QuoteBlock[] {
  const ranges = marks.flatMap((m) => { const from = m ? text.indexOf(m) : -1; return from < 0 ? [] : [{ from, to: from + m.length }]; });
  const out: QuoteBlock[] = [];
  let rows: { cells: string[]; marked: boolean }[] = [];
  const flush = () => { if (rows.length) out.push(...table(rows)); rows = []; };
  let at = 0;
  for (const line of text.split('\n')) {
    const from = at, to = at + line.length;
    at = to + 1;
    if (!line.trim()) continue;
    if (/\s\|\s/.test(line) && cellsOf(line).length > 1) { rows.push({ cells: cellsOf(line.trim()), marked: ranges.some((r) => r.from < to && r.to > from) }); continue; }
    flush();
    const edges = [...new Set([from, to, ...ranges.flatMap((r) => [r.from, r.to]).filter((e) => e > from && e < to)])].sort((a, b) => a - b);
    out.push({ kind: 'text', segments: edges.slice(1).map((end, i) => ({ text: text.slice(edges[i], end), marked: ranges.some((r) => r.from <= edges[i] && r.to >= end) })) });
  }
  flush();
  return out;
}
