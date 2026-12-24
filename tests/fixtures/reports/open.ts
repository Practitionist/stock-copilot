import { getDocumentProxy } from 'unpdf';
import { pageText, type PdfDocument } from '../../../src/server/reports/read/pdf-pages.ts';
import type { PageText } from '../../../src/server/reports/read/layout.ts';

/** Every page of a test PDF, through the same library and code the product uses. */
export async function openPages(pdf: Uint8Array): Promise<PageText[]> {
  const doc = await getDocumentProxy(new Uint8Array(pdf)) as unknown as PdfDocument;
  const pages: PageText[] = [];
  for (let n = 1; n <= doc.numPages; n += 1) pages.push(await pageText(doc, n));
  return pages;
}
