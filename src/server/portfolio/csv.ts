/** Reads broker holdings exports. Pure: it never guesses a symbol, a quantity or a price. */
export interface CsvRow { line: number; symbol: string; isin: string | null; quantity: number | null; avgCost: number | null; /** What the cells said, so the preview can show it. */ typed: { quantity: string; avgCost: string }; error: string | null }
export type CsvFormat = 'zerodha-kite' | 'zerodha-console' | 'groww' | 'generic';

export interface CsvRecord { line: number; cells: string[]; /** A quotation mark was opened and never closed properly. */ broken?: boolean }
/**
 * RFC 4180 records, so a quoted comma or line break stays inside its cell. A quotation mark that is never closed, or
 * that closes in the middle of another cell, would swallow the lines after it: that line is marked and reading goes on below it.
 */
export function parseDelimited(text: string): CsvRecord[] {
  const source = text.replace(/^\uFEFF/, '');
  const firstLine = source.slice(0, source.search(/\r?\n|$/));
  const delimiter = ['\t', ';', ','].find((d) => firstLine.includes(d) && !firstLine.includes(',')) ?? (source.split('\n', 30).some((l) => l.split('\t').length > 2) ? '\t' : ',');
  const records: CsvRecord[] = [];
  let cells: string[] = [], cell = '', line = 1, startedAt = 1, start = 0;
  const end = (next: number) => { cells.push(cell.trim()); if (cells.some(Boolean)) records.push({ line: startedAt, cells }); cells = []; cell = ''; startedAt = line; start = next; };
  /** Reads a quoted cell that opens at `from`. Null when it does not end where a cell can end. */
  const quoted = (from: number): { text: string; next: number } | null => {
    let out = '';
    for (let i = from + 1; i < source.length; i += 1) {
      if (source[i] !== '"') { out += source[i]; continue; }
      if (source[i + 1] === '"') { out += '"'; i += 1; continue; }
      const rest = /^[ \u00A0]*/.exec(source.slice(i + 1, i + 40))![0].length;
      const after = source[i + 1 + rest];
      return after === undefined || after === delimiter || after === '\n' || after === '\r' ? { text: out, next: i + 1 } : null;
    }
    return null;
  };
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '"' && cell.trim() === '') {
      const found = quoted(i);
      if (found) { cell = found.text; line += found.text.split('\n').length - 1; i = found.next - 1; continue; }
      const stop = source.indexOf('\n', i);
      const whole = source.slice(start, stop < 0 ? source.length : stop);
      records.push({ line: startedAt, cells: whole.split(delimiter).map((c) => c.replace(/"/g, '').trim()), broken: true });
      if (stop < 0) return records;
      line += 1; cells = []; cell = ''; startedAt = line; start = stop + 1; i = stop;
    } else if (ch === delimiter) { cells.push(cell.trim()); cell = ''; }
    else if (ch === '\n') { line += 1; end(i + 1); }
    else if (ch !== '\r') cell += ch;
  }
  end(source.length);
  return records;
}

const normalise = (h: string) => h.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// Whole header names only. "Cost basis" and "invested" are totals, not the price of one share, so they are not listed.
const HEADERS = {
  symbol: ['symbol', 'ticker', 'instrument', 'tradingsymbol', 'trading symbol', 'scrip', 'stock symbol', 'nse symbol'],
  name: ['stock name', 'company', 'company name', 'name', 'security name', 'scrip name', 'stock', 'security'],
  isin: ['isin', 'isin code', 'isin number'],
  quantity: ['quantity', 'qty', 'quantity available', 'shares', 'units', 'net qty', 'net quantity', 'holding quantity', 'total quantity'],
  avgCost: ['avg cost', 'average cost', 'average price', 'avg price', 'average buy price', 'avg buy price', 'buy average', 'buy avg', 'average cost price', 'avg cost price', 'average cost basis', 'cost basis per share', 'purchase price', 'buy price', 'avgcost'],
} as const;
type Field = keyof typeof HEADERS;
type Columns = Partial<Record<Field, number>>;

function findHeader(records: CsvRecord[]): { index: number; columns: Columns } | null {
  // Zerodha Console and Groww put the client's details above the table; those lines are skipped, not stored.
  for (let index = 0; index < Math.min(records.length, 40); index += 1) {
    const names = records[index].cells.map(normalise);
    const columns: Columns = {};
    for (const field of Object.keys(HEADERS) as Field[]) for (const alias of HEADERS[field]) { const at = names.indexOf(alias); if (at >= 0) { columns[field] = at; break; } }
    if (columns.quantity !== undefined && (columns.symbol !== undefined || columns.isin !== undefined || columns.name !== undefined)) return { index, columns };
  }
  return null;
}

const GROUPED = /^\d{1,3}(?:,\d{3})+(?:\.\d*)?$|^\d{1,2}(?:,\d{2})*,\d{3}(?:\.\d*)?$/; // 1,234,567 or 12,34,567
/** Handles "1,23,456.50", "1,234,567" and "₹ 500". Anything else, "1,5" included, is not a number: we ask instead of guessing. */
export function parseAmount(raw: string | undefined): number | null {
  const text = (raw ?? '').replace(/^\s*(?:₹|\$|rs\.?|inr|usd)|[\s\u00A0]/gi, '').replace(/^\u2212/, '-');
  const [minus, digits] = text.startsWith('-') ? [-1, text.slice(1)] : [1, text];
  if (!GROUPED.test(digits) && !/^(?:\d+\.?\d*|\.\d+)$/.test(digits)) return null;
  const value = Number(digits.replace(/,/g, ''));
  return Number.isFinite(value) ? minus * value : null;
}

const quote = (cell: string) => `“${cell.length > 30 ? `${cell.slice(0, 30)}…` : cell}”`;
/** What is wrong with a cell that should hold a number, or null when it is fine. */
export function amountProblem(name: string, cell: string, allowZero: boolean): string | null {
  if (!cell) return `The ${name} is missing.`;
  if (/^[=+@]/.test(cell) && !/^\+\d/.test(cell)) return `The ${name} is a formula, ${quote(cell)}. Save the file with values instead of formulas.`;
  const value = parseAmount(cell);
  if (value === null) return `The ${name} ${quote(cell)} is not a number.`;
  if (value < 0 || (value === 0 && !allowZero)) return `The ${name} is ${cell}. It must be ${allowZero ? 'zero or more' : 'above zero'}.`;
  return value > 1e10 ? `The ${name} is too large.` : null;
}

export const EXCEL_FILE = 'This is an Excel file, not a CSV. Open it in your spreadsheet app, choose “Save as” or “Download as” CSV, then choose that file.';
export const EMPTY_FILE = 'This file is empty. Export your holdings from your broker again, then choose the new file.';
/** Excel workbooks are ZIP archives or old Office files, and some brokers send a web page under an Excel name. */
export function fileProblem(text: string): string | null {
  if (!text.trim()) return EMPTY_FILE;
  if (/^PK\u0003\u0004/.test(text) || text.includes('\u0000') || /^\s*<(?:!doctype|html|table|\?xml)/i.test(text)) return EXCEL_FILE;
  return null;
}

export function parseHoldingsCsv(csv: string): { format: CsvFormat; rows: CsvRow[]; error: string | null } {
  const unreadable = fileProblem(csv);
  if (unreadable) return { format: 'generic', rows: [], error: unreadable };
  const records = parseDelimited(csv);
  const header = findHeader(records);
  if (!header) return { format: 'generic', rows: [], error: 'We could not find the column names. The file needs a symbol (or ISIN) column and a quantity column.' };
  const names = records[header.index].cells.map(normalise);
  const format: CsvFormat = names.includes('instrument') && names.includes('ltp') ? 'zerodha-kite' : names.includes('quantity available') ? 'zerodha-console' : names.includes('stock name') && names.includes('isin') ? 'groww' : 'generic';
  const { columns } = header, width = names.length;
  const at = (cells: string[], field: Field) => { const i = columns[field]; return i === undefined ? undefined : cells[i]; };

  const rows = records.slice(header.index + 1).flatMap(({ line, cells, broken }): CsvRow[] => {
    const symbol = (at(cells, 'symbol') || at(cells, 'name') || '').trim();
    const isinText = (at(cells, 'isin') ?? '').trim().toUpperCase();
    const isin = /^[A-Z]{2}[A-Z0-9]{9}\d$/.test(isinText) ? isinText : null;
    if ((!symbol && !isin) || /^(grand )?total\b/i.test(symbol)) return [];
    const typed = { quantity: (at(cells, 'quantity') ?? '').trim(), avgCost: (at(cells, 'avgCost') ?? '').trim() };
    // An unquoted 3,150.00 splits in two and moves every later value along, so nothing on the line can be trusted.
    const spilled = cells.slice(width).some(Boolean);
    const unread = broken || spilled;
    const error = spilled && !broken ? `This line has ${cells.length} values, but the file has ${width} columns, so we cannot tell which is which. A comma inside a number usually causes this: write 3150.00, or put the number in quotation marks, "3,150.00".`
      : broken ? 'A quotation mark on this line is never closed, so the line cannot be read. Fix it in the file and check again.'
      : amountProblem('quantity', typed.quantity, false) ?? amountProblem('average price', typed.avgCost, true);
    // Kite adds the trading series, as in "IDEA-BE". Real symbols such as "BAJAJ-AUTO" are left alone.
    return [{ line, symbol: (symbol || isin!).replace(/-(BE|BZ|BL|EQ|SM|ST|T)$/i, ''), isin, quantity: unread ? null : parseAmount(typed.quantity), avgCost: unread ? null : parseAmount(typed.avgCost), typed, error }];
  });
  return { format, rows, error: rows.length === 0 ? 'The file has column names but no holdings below them. Export your holdings again, or paste the rows.' : null };
}
