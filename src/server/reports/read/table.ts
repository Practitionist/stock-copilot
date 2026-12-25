import type { Place, ReadCell, ReadPeriod, ReadUnit, ReportBasis, ReportStatement } from '../../../contracts/report.ts';
import { basisNamed, closeUp, isInternational, isPartYear, isRestated, namesMonth, periodEnd, statementNamed, unitIn } from './headings.ts';
import { placeAround, startsWithWords, textOf, type Line, type Word } from './layout.ts';
import { isAmount, isFigureLike, isYear, parseFigure } from './numbers.ts';

/** One statement, or part of one, as found on one panel of a page. */
export interface RawRow { label: string; under: string[]; places: Place[]; cells: (ReadCell | null)[] }
export interface RawTable { page: number; title: string | null; kind: ReportStatement | null; basis: ReportBasis | null; unit: ReadUnit | null; /** Empty when the columns carry no year, as on a second page. */ periods: ReadPeriod[]; columns: number; partYear: boolean; /** Under IFRS, not the rules Indian law asks for. */ international: boolean; rows: RawRow[] }

interface Column { x0: number; x1: number; words: Word[] }
const HEADING_LINES = 14;
const NOTE_REF = /^\(?(?:\d{1,2}(?:\.\d{1,2}|(?:,\d{1,2})+)?(?:\s?\(?[A-Za-z]{1,3}\)?)?|[IVX]{1,5}|[A-Z]\d{0,2})\)?[,&]?$/;
const NOTE_HEAD = /^(?:notes?|note\s*no\.?|notes?\s*(?:no|ref)\.?|schedules?|sch\.?|ref\.?|no\.?|nos\.?)$/i;
/** After these the page holds signatures, or small print with numbers in it. */
const END = /^(?:(?:the|see)?\s*accompanying\s+(?:notes|schedules)|as\s+per\s+our\s+(?:report|attached)|for\s+and\s+on\s+behalf|in\s+terms\s+of\s+our\s+report|(?:the\s+)?(?:above|notes?|schedules?)\b.{0,60}\bintegral\s+part|chartered\s+accountants|significant\s+accounting\s+policies)/i;

/** A mark where a figure would be: "^" with "less than 1 million" at the foot of the page. */
const MARK = /^[*#^†‡@$]{1,3}$/;
/** The figures at the end of a line: everything after its last word. */
function tail(words: readonly Word[]): Word[] {
  let from = words.length;
  while (from > 0 && (MARK.test(words[from - 1].text) || isFigureLike(words[from - 1].text) || NOTE_REF.test(words[from - 1].text) || /^[₹`%]$/.test(words[from - 1].text) || /^(?:N\.?A\.?|nil)$/i.test(words[from - 1].text) || /^\(?[\d,.]+%?\)?$/.test(words[from - 1].text))) from -= 1;
  return words.slice(from);
}

const isPlainFigure = (w: Word) => isFigureLike(w.text) && !isYear(w.text);
/** A row of a table: a sure amount, or words followed by two figures. A small company in crore prints "345" and "290". */
const hasFigures = (l: Line): boolean => { const t = tail(l.words); return t.some((w) => isAmount(w.text)) || (startsWithWords(l) && t.filter(isPlainFigure).length >= 2 && !statementNamed(textOf(l.words))); };

/** Columns are the bands in which figures stand above each other, whether they are set to the left, right or middle. */
function columnsIn(lines: readonly Line[]): Column[] {
  const rows = lines.filter(hasFigures).map((l) => tail(l.words));
  const words = rows.flat().filter((w) => !/^[₹`]$/.test(w.text)).sort((a, b) => a.x0 - b.x0);
  const bands: Column[] = [];
  for (const w of words) {
    const last = bands.at(-1);
    if (last && w.x0 <= last.x1) { last.x1 = Math.max(last.x1, w.x1); last.words.push(w); } else bands.push({ x0: w.x0, x1: w.x1, words: [w] });
  }
  const most = Math.max(0, ...bands.map((b) => b.words.length));
  return bands.filter((b) => b.words.length >= Math.max(2, most * 0.12));
}
const middle = (w: { x0: number; x1: number }) => (w.x0 + w.x1) / 2;

/** `sides` are lines printed up the side of the page, where some reports put the title and the unit. */
export function readTable(printed: readonly Line[], page: number, sides: readonly string[] = []): RawTable | null {
  const lines = withoutPageNumber(printed, page);
  const all = columnsIn(lines);
  if (!all.length) return null;
  const notes = all.slice(0, -1).filter((c, i) => isNoteColumn(c, lines, i === 0 && all.length > 2));
  const money = all.filter((c) => !notes.includes(c) && c.words.some(isPlainFigure));
  if (!money.length) return null;
  const inMoney = (w: Word) => money.findIndex((c) => middle(w) >= c.x0 - w.h && middle(w) <= c.x1 + w.h);
  // The first row with words on the left and a real amount ends the heading.
  const first = lines.findIndex((l) => startsWithWords(l) && hasFigures(l) && tail(l.words).some((w) => isPlainFigure(w) && inMoney(w) >= 0) && !statementNamed(textOf(l.words)));
  if (first < 0) return null;

  const heading = lines.slice(0, first);
  // Two or three references on a whole page make no column of their own, but the word "Notes" above them says what they are.
  const noteHead = notes.length ? undefined : heading.slice(-HEADING_LINES).flatMap((l) => l.words).findLast((w) => NOTE_HEAD.test(w.text) && w.x1 < money[0].x0);
  if (noteHead) notes.push({ x0: noteHead.x0, x1: noteHead.x1, words: [] });
  const named = heading.slice(0, HEADING_LINES).flatMap((l, i) => titleAt(heading, i) ?? []);
  const title = named[0] ?? null, aside = title ? null : besideTable(sides), name = title?.text ?? aside?.text ?? null;
  const head = heading.slice(title ? title.from : Math.max(0, first - HEADING_LINES));
  const around = head.map((l) => textOf(l.words)).join(' ');
  const slots = money.map((c, i) => ({ from: i === 0 ? c.x0 - Math.max(30, (money[1]?.x0 ?? c.x1 + 60) - c.x1) : (money[i - 1].x1 + c.x0) / 2, to: i === money.length - 1 ? Infinity : (c.x1 + money[i + 1].x0) / 2 }));
  // The line that names the statement is not the heading of a column, even when it runs over one.
  const over = head.filter((l) => !statementNamed(textOf(l.words)));
  const heads = slots.map((s) => over.map((l) => textOf(l.words.filter((w) => middle(w) > s.from && middle(w) <= s.to))).filter(Boolean).join(' '));
  let ends = heads.map((h) => periodEnd(h, around));
  if (ends.some((e) => e === null)) {
    // One heading can stretch over all years: "As at March 31," above "2026   2025". Then the years stand in order.
    const years = over.map((l) => l.words.filter((w) => isYear(w.text.replace(/[^\d]/g, '')) && w.x0 > slots[0].from)).findLast((ws) => ws.length === money.length);
    if (years) ends = years.map((w) => periodEnd(w.text.replace(/[^\d]/g, ''), around));
  }
  const dated = ends.flatMap((end, i) => (end ? [{ end, restated: isRestated(heads[i]), column: money[i] }] : []));
  // The same day twice means two sets of columns, such as consolidated beside standalone. That is not guessed at.
  const clear = new Set(dated.map((d) => d.end)).size === dated.length;
  const used = dated.length && clear ? dated.map((d) => d.column) : dated.length ? [] : money;
  if (!used.length) return null;

  // What the top or the foot of the page calls the accounts, when the title does not say.
  const running = [printed.slice(0, 3).map((l) => textOf(l.words)), printed.slice(-2).map((l) => textOf(l.words)), sides].map((t) => t.filter((x) => /financial\s+statements?/i.test(x)).join(' '));
  return {
    page, title: name, kind: title?.kind ?? aside?.kind ?? null, basis: [name ?? '', ...running].reduce<ReportBasis | null>((b, t) => b ?? basisNamed(t), null), unit: unitOf(lines, title?.from ?? 0, first) ?? sides.reduce<ReadUnit | null>((u, t) => u ?? unitIn(t), null), partYear: isPartYear(heads.join(' ')),
    international: [name ?? '', ...running, ...heading.slice(0, HEADING_LINES).map((l) => textOf(l.words))].some(isInternational),
    periods: dated.map(({ end, restated }) => ({ end, restated })), columns: used.length,
    rows: rowsOf(lines.slice(headingsFrom(lines, first, slots[0].from)), used, notes, page),
  };
}

/** The one statement named beside the table. Two different ones are not chosen between. */
function besideTable(sides: readonly string[]): { text: string; kind: ReportStatement } | null {
  const named = sides.flatMap((text) => { const kind = statementNamed(text); return kind ? [{ text: closeUp(text), kind }] : []; });
  return new Set(named.map((n) => n.kind)).size === 1 ? named[0] : null;
}
/** The page number in the top or bottom line can stand right under the figures, and is not one of them. */
function withoutPageNumber(lines: readonly Line[], page: number): readonly Line[] {
  const isFurniture = (l: Line | undefined) => { const n = l?.words.filter((w) => isFigureLike(w.text)) ?? []; return n.length === 1 && !namesMonth(textOf(l!.words)) && /^\d{1,4}$/.test(n[0].text) && Math.abs(Number(n[0].text) - page) <= MOST_FRONT_PAGES; };
  return lines.filter((l, i) => !((i < 2 || i >= lines.length - 2) && isFurniture(l)));
}
/** Covers and inserts put the printed number of a page a little off its place in the file. */
const MOST_FRONT_PAGES = 40;

/** "Current liabilities" can stand right above the first row, under the dates. It is needed to tell two rows called "Borrowings" apart. */
function headingsFrom(lines: readonly Line[], first: number, columnsFrom: number): number {
  let from = first;
  while (from > 0) {
    const l = lines[from - 1], text = textOf(l.words);
    if (!startsWithWords(l) || l.words.some((w) => middle(w) > columnsFrom) || statementNamed(text) || unitIn(text) || /^particulars|^as\s+(?:at|on)\b|limited$|\b(?:19|20)\d\d\b/i.test(text)) break;
    from -= 1;
  }
  return from;
}

/** A title can take two lines: "Consolidated statement of" and "profit and loss". */
function titleAt(lines: readonly Line[], i: number): { from: number; text: string; kind: ReportStatement } | null {
  const own = closeUp(textOf(lines[i].words)), next = lines[i + 1] ? `${own} ${closeUp(textOf(lines[i + 1].words))}` : own;
  const kind = statementNamed(own);
  if (kind) { const before = i > 0 && /^(?:consolidated|standalone)$/i.test(textOf(lines[i - 1].words)) ? `${textOf(lines[i - 1].words)} ` : ''; return { from: before ? i - 1 : i, text: before + own, kind }; }
  const both = /\b(?:of|and|&|consolidated|standalone)$/i.test(own) ? statementNamed(next) : null;
  return both ? { from: i, text: next, kind: both } : null;
}

/** Nearest to the table first, then anywhere on the page. */
function unitOf(lines: readonly Line[], from: number, first: number): ReadUnit | null {
  const texts = lines.map((l) => textOf(l.words));
  for (const t of texts.slice(from, first)) { const u = unitIn(t); if (u) return u; }
  for (const t of [...texts.slice(0, from), ...texts.slice(first).filter((x) => /\b(?:in|amounts?)\b/i.test(x) && !/\d,\d/.test(x))]) { const u = unitIn(t); if (u) return u; }
  return null;
}

/** Named "Note", or standing first of three and more columns and holding nothing but short references. */
function isNoteColumn(c: Column, lines: readonly Line[], first: boolean): boolean {
  const top = Math.min(...c.words.map((w) => w.y));
  const headed = lines.filter((l) => l.y < top).some((l) => l.words.some((w) => NOTE_HEAD.test(w.text) && w.x1 >= c.x0 - w.h && w.x0 <= c.x1 + w.h));
  const refs = c.words.filter((w) => NOTE_REF.test(w.text) && !/^\(\d+\)$/.test(w.text) && !/\.\d0$/.test(w.text)).length / c.words.length;
  return headed ? refs >= 0.5 : first && refs >= 0.85;
}

const LOWER = /^\(?[a-z]/, GOES_ON = /(?:[-–,/&]|\b(?:and|of|or|in|to|for|from|the|by|on|with|than|other))$/i;
/** "(a)", "(ii)", "IV.", "2." before a label. */
export const MARKER = /^(?:\(?(?:[ivx]{1,5}|[a-z]|\d{1,2})\)|(?:[IVX]{1,5}|\d{1,2}|[A-Z])[.)])\s+/;

const MAIN = /^(?:(?:non[\s-]*)?current\s+(?:assets|liabilities)|equity|assets|liabilities|capital\s+and\s+liabilities|equity\s+and\s+liabilities|(?:cash\s*flows?\s+)?(?:from\s+|used\s+in\s+)?(?:operating|investing|financing)\s+activities|income|expenses|expenditure|earnings|(?:profit|total\s+comprehensive|other\s+comprehensive).*attributable)\b/i;
const isMain = (heading: string) => MAIN.test(heading.replace(MARKER, ''));

function rowsOf(lines: readonly Line[], columns: readonly Column[], notes: readonly Column[], page: number): RawRow[] {
  const rows: (RawRow & { indent: number; y: number; h: number })[] = [];
  let waiting: { text: string; words: Word[]; indent: number; y: number }[] = [];
  let under: { text: string; indent: number }[] = [];
  const heading = () => {
    // Many reports do not indent, so "Financial assets" must not hide that it stands under "Current assets".
    for (const w of waiting) under = [...under.filter((u) => u.indent < w.indent - 1 || (isMain(u.text) && !isMain(w.text))), { text: w.text, indent: w.indent }].slice(-4);
    waiting = [];
  };
  for (const line of lines) {
    const text = textOf(line.words);
    if (END.test(text)) break;
    const edge = Math.min(...columns.map((c) => c.x0)), noteEdge = notes.length ? Math.min(...notes.map((n) => n.x0)) : edge;
    const figures = tail(line.words).filter((w) => middle(w) > edge - w.h);
    const placed = columns.map((c) => figures.filter((w) => middle(w) >= c.x0 - w.h * 0.5 && middle(w) <= c.x1 + w.h * 0.5 && !/^[₹`]$/.test(w.text)));
    const label = line.words.filter((w) => !figures.includes(w) && !(middle(w) >= noteEdge - w.h && (NOTE_REF.test(w.text) || /^(?:&|and|,|to|-)$/.test(w.text))));
    const words = textOf(label);
    const cells = placed.map((all): ReadCell | null => { const ws = all.some((w) => !MARK.test(w.text)) ? all.filter((w) => !MARK.test(w.text)) : all; if (!ws.length) return null; const t = textOf(ws); return { text: t, value: ws.length === 1 ? parseFigure(t) : null, places: placeAround(ws) }; });
    const filled = cells.some((c) => c !== null);
    const last = rows.at(-1);

    // A figure too long for its column: "1,23," with "456" under it.
    if (filled && !words && last && line.y - last.y < line.h * 1.6 && cells.every((c, i) => c === null || (/,$/.test(last.cells[i]?.text ?? '') && /^\d[\d,]*\)?$/.test(c.text)))) {
      last.cells = last.cells.map((c, i) => { const more = cells[i]; if (!c || !more) return c; const t = c.text + more.text; return { text: t, value: parseFigure(t), places: [...c.places, ...more.places] }; });
      continue;
    }
    if (!filled) {
      // "[Refer Schedule 18 (4)]" on a line of its own is about the heading above it and does not take its place.
      if (!/\p{L}/u.test(words) || /^[[(]?\s*(?:refer|see)\b.{0,60}$/i.test(words)) continue;
      const indent = label[0].x0;
      // The rest of a label whose figures stood on its first or middle line.
      if (last && !waiting.length && line.y - last.y < line.h * 1.7 && ((LOWER.test(words) && !MARKER.test(words)) || GOES_ON.test(last.label))) { last.label = join(last.label, words); last.places = placeAround([...last.places.map((place) => ({ place })), ...label]); last.y = line.y; continue; }
      const before = waiting.at(-1);
      if (before && line.y - before.y < line.h * 1.7 && ((LOWER.test(words) && !MARKER.test(words)) || GOES_ON.test(before.text))) { before.text = join(before.text, words); before.words.push(...label); before.y = line.y; } else waiting.push({ text: words, words: [...label], indent, y: line.y });
      continue;
    }
    if (!words && !waiting.length) {
      // A total printed without a name. It is kept so that sums can be checked.
      rows.push({ label: '', under: under.map((u) => u.text), places: placeAround(figures), cells, indent: 0, y: line.y, h: line.h });
      continue;
    }
    const start = waiting.at(-1);
    const joins = start && line.y - start.y < line.h * 1.9 && (!words || (LOWER.test(words) && !MARKER.test(words)) || GOES_ON.test(start.text));
    if (joins) waiting.pop();
    heading();
    const full = joins ? join(start.text, words) : words, parts = joins ? [...start.words, ...label] : label;
    const indent = joins ? start.indent : label[0]?.x0 ?? 0;
    under = under.filter((u) => u.indent <= indent + 1);
    rows.push({ label: full, under: under.map((u) => u.text), places: placeAround(parts.length ? parts : figures), cells, indent, y: line.y, h: line.h });
  }
  return rows.map(({ label, under: u, places, cells }) => ({ label, under: u, places: places.map((p) => ({ ...p, page })), cells }));
}
const join = (a: string, b: string) => (!b ? a : /\p{L}[-–]$/u.test(a) ? a + b : `${a} ${b}`).slice(0, 400);
