import type { PageText, TextItem } from './layout.ts';

interface PdfPage { getTextContent(): Promise<{ items: readonly object[] }>; cleanup(): unknown }
export interface PdfDocument { numPages: number; getPage(n: number): Promise<PdfPage> }

/** A page with more pieces of text than this is not a printed statement. It is skipped, so one page cannot use up the time of all. */
export const MAX_ITEMS = 12_000;
export async function pageText(pdf: PdfDocument, page: number): Promise<PageText> {
  const p = await pdf.getPage(page);
  try {
    const { items } = await p.getTextContent();
    if (items.length > MAX_ITEMS) return { page, items: [] };
    return { page, items: items.flatMap((i) => ('str' in i && 'transform' in i ? [i as TextItem] : [])) };
  } finally { p.cleanup(); }
}
