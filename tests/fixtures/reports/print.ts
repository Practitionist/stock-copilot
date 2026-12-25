import { widthOf, type Draw, type Page } from './pdf.ts';

export interface Row { label: string; note?: string; /** In printed units. Null prints a dash. */ values?: (number | null)[]; indent?: number; bold?: boolean; /** Decimals of this row only, as for earnings per share. */ decimals?: number }
export interface Style {
  /** Indian grouping (1,23,456) or western (123,456). */ grouping: 'indian' | 'western'; decimals: 0 | 2; align: 'right' | 'left'; size: number; gap: number;
  labelX: number; /** Longer labels go on another line. */ labelWidth: number; /** Where the figures stand when a label takes several lines. */ figuresOn: 'first' | 'last' | 'middle'; noteX: number | null; columns: number[];
  /** Figures drawn in two pieces, or with the bracket apart. */ pieces: boolean;
}
export const STYLE: Style = { grouping: 'indian', decimals: 0, align: 'right', size: 8, gap: 12, labelX: 45, labelWidth: 250, figuresOn: 'last', noteX: 335, columns: [450, 540], pieces: false };

export function figure(v: number | null, s: Style, decimals: number = s.decimals): string {
  if (v === null) return '-';
  const [whole, part] = Math.abs(v).toFixed(decimals).split('.');
  const grouped = s.grouping === 'western' ? whole.replace(/\B(?=(\d{3})+$)/g, ',') : whole.length <= 3 ? whole : `${whole.slice(0, -3).replace(/\B(?=(\d{2})+$)/g, ',')},${whole.slice(-3)}`;
  const text = part ? `${grouped}.${part}` : grouped;
  return v < 0 ? `(${text})` : text;
}
function wrap(text: string, width: number, size: number): string[] {
  const lines: string[] = [];
  for (const w of text.split(' ')) { const last = lines.at(-1); if (last !== undefined && widthOf(`${last} ${w}`, size) <= width) lines[lines.length - 1] = `${last} ${w}`; else lines.push(w); }
  return lines;
}

export interface Statement { /** Page heading, title, unit and so on, centred. */ top: string[]; /** Lines over each column, first column first. */ heads: string[][]; rows: Row[]; foot?: string[] }
/** Draws one statement and returns where it ended, so another page or a second table can follow. */
export function print(st: Statement, style: Partial<Style> = {}, at: { y?: number; x?: number; width?: number } = {}): Draw[] {
  const s = { ...STYLE, ...style }, { size } = s, dx = at.x ?? 0;
  const out: Draw[] = [];
  let y = at.y ?? 60;
  const line = () => { y += s.gap; };
  for (const t of st.top) { out.push({ x: dx + (at.width ?? 595) / 2 - widthOf(t, size + 1) / 2, y, text: t, size: size + 1, bold: true }); line(); }
  line();
  const deep = Math.max(0, ...st.heads.map((h) => h.length));
  for (let i = 0; i < deep; i += 1) {
    if (i === 0) { out.push({ x: dx + s.labelX, y, text: 'Particulars', size, bold: true }); if (s.noteX !== null) out.push({ x: dx + s.noteX, y, text: 'Note', size, bold: true }); }
    st.heads.forEach((h, c) => { if (h[i]) out.push({ x: dx + s.columns[c], y, text: h[i], size, bold: true, right: s.align === 'right' }); });
    line();
  }
  for (const r of st.rows) {
    const parts = wrap(r.label, s.labelWidth, size), on = s.figuresOn === 'first' ? 0 : parts.length - 1, up = s.figuresOn === 'middle' ? (parts.length - 1) * s.gap / 2 : 0;
    for (const [i, text] of (parts.length ? parts : ['']).entries()) {
      if (text) out.push({ x: dx + s.labelX + (r.indent ?? 0) * 10, y, text, size, bold: r.bold });
      if (i === on) {
        if (r.note && s.noteX !== null) out.push({ x: dx + s.noteX, y: y - up, text: r.note, size });
        r.values?.forEach((v, c) => out.push(...cell(figure(v, s, r.decimals), dx + s.columns[c], y - up, s)));
      }
      line();
    }
  }
  line();
  for (const t of st.foot ?? []) { out.push({ x: dx + s.labelX, y, text: t, size }); line(); }
  return out;
}
function cell(text: string, x: number, y: number, s: Style): Draw[] {
  const { size } = s, start = s.align === 'right' ? x - widthOf(text, size) : x;
  if (!s.pieces || text.length < 5) return [{ x: start, y, text, size }];
  const cut = /^\(/.test(text) ? 1 : text.lastIndexOf(',') + 1;
  return cut <= 0 ? [{ x: start, y, text, size }] : [{ x: start, y, text: text.slice(0, cut), size }, { x: start + widthOf(text.slice(0, cut), size), y, text: text.slice(cut), size }];
}
export const pageOf = (draws: Draw[], more: Partial<Page> = {}): Page => ({ draws, ...more });
/** A page of ordinary prose that talks about the statements, as auditors do. */
export const prose = (lines: string[]): Page => ({ draws: lines.map((text, i) => ({ x: 45, y: 60 + i * 14, text, size: 9 })) });
