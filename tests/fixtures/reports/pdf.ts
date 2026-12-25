/** Draws PDFs for tests: text at exact places, so a page can imitate the layout of a printed statement. No binary files needed. */
export interface Draw { x: number; y: number; text: string; size?: number; bold?: boolean; /** x is the right edge instead of the left. */ right?: boolean; /** Runs up the page, as a title beside the table does. */ up?: boolean }
export interface Page { width?: number; height?: number; draws: Draw[]; /** Turns the whole page the way a viewer does. */ rotate?: 0 | 90 | 180 | 270; /** Text drawn sideways on an upright page, as landscape tables often are. */ sideways?: boolean }

/** Widths of Helvetica, in thousandths of its size, for the characters figures and labels use. */
const WIDTHS: Record<string, number> = { ' ': 278, ',': 278, '.': 278, '(': 333, ')': 333, '-': 333, "'": 191, '/': 278, i: 222, l: 222, j: 222, t: 278, f: 278, r: 333, s: 500, c: 500, k: 500, v: 500, x: 500, y: 500, z: 500, m: 833, w: 722, I: 278, J: 500, L: 556, M: 833, W: 944, T: 611, F: 611, Z: 611, '&': 667, '`': 333, '%': 889 };
export const widthOf = (text: string, size: number): number => [...text].reduce((n, c) => n + (WIDTHS[c] ?? (/[A-Z]/.test(c) ? 690 : 556)), 0) * size / 1000;

/** Maps the back-tick of the font to the rupee sign, as fonts in Indian reports do. */
const TO_UNICODE = `/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /R def 1 begincodespacerange <00> <FF> endcodespacerange 2 beginbfrange <20> <5F> <0020> <61> <7E> <0061> endbfrange 1 beginbfchar <60> <20B9> endbfchar endcmap end end`;
export function drawPdf(pages: readonly Page[], options: { rupee?: boolean } = {}): Uint8Array {
  const objects: string[] = [];
  const first = 6;
  const kids = pages.map((_, i) => `${first + i * 2} 0 R`).join(' ');
  const unicode = options.rupee ? ' /ToUnicode 5 0 R' : '';
  objects.push('<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`, `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding${unicode} >>`, `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding${unicode} >>`, `<< /Length ${TO_UNICODE.length} >>\nstream\n${TO_UNICODE}\nendstream`);
  pages.forEach((p, i) => {
    const { width = 595, height = 842 } = p;
    const stream = p.draws.map(({ x, y, text, size = 8, bold, right, up }) => {
      const at = right ? x - widthOf(text, size) : x;
      // y counts from the top, as one reads.
      const m = p.sideways ? `0 1 -1 0 ${n(y)} ${n(at)}` : up ? `0 1 -1 0 ${n(x)} ${n(height - y)}` : `1 0 0 1 ${n(at)} ${n(height - y)}`;
      return `BT /F${bold ? 2 : 1} ${size} Tf ${m} Tm (${text.replace(/₹/g, '`').replace(/[\\()]/g, '\\$&')}) Tj ET`;
    }).join('\n');
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}]${p.rotate ? ` /Rotate ${p.rotate}` : ''} /Contents ${first + 1 + i * 2} 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> >>`, `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });
  let out = '%PDF-1.4\n';
  const offsets = objects.map((body, i) => { const at = out.length; out += `${i + 1} 0 obj\n${body}\nendobj\n`; return at; });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Uint8Array.from(out, (c) => c.charCodeAt(0));
}
const n = (v: number) => v.toFixed(2);
