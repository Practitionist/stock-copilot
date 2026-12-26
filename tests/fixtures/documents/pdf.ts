import { drawPdf } from '../reports/pdf.ts';
/** Lines of text as a PDF with real rupee signs. Wide pages for slides. */
export const linesPdf = (pages: readonly string[][], wide = false): Uint8Array =>
  drawPdf(pages.map((lines) => ({ ...(wide ? { width: 960, height: 540 } : {}), draws: lines.map((text, i) => ({ x: 40, y: 50 + i * 16, size: 9, text: text.replace(/[–—]/g, '-').replace(/[’‘]/g, "'").replace(/•/g, '*') })) })), { rupee: true });
