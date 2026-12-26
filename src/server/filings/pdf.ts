import 'server-only';
import { getDocumentProxy } from 'unpdf';
import { MAX_UPLOAD_BYTES, TOO_LARGE } from '@/lib/upload-limit';
import { AppError } from '@/server/lib/errors';
import { TooSlow, within } from '@/server/lib/within';
import type { Chunk } from './chunk';
import { cleanText } from './html';
import type { PageLines } from './read/lines';
import { readDocument } from './read/read';
import type { Origin } from './read/recognise';
import type { Details } from './read/recognise';

/**
 * The longest real report we have seen is a bank's, with 629 pages. Measured on real reports: 8 ms of work a page. 1,016
 * pages, 18 MB, took 7 seconds and 370 MB in all. A function has 2 GB and minutes, so there is room for a slower machine.
 */
export const MAX_PDF_PAGES = 1000;
/**
 * Real reports take 3 to 9 seconds, and one took 39 on a machine that was busy with other work. A file made to be slow is
 * stopped with a message, well before the request itself is cut off after 300 seconds.
 */
const READ_MS = 150_000;
const TOO_SLOW = 'This PDF takes too long to read. It may be damaged or unusually complex.';

export function assertPdf(bytes: Uint8Array): void {
  if (bytes.byteLength > MAX_UPLOAD_BYTES) throw new AppError('INVALID_INPUT', TOO_LARGE);
  // The file's own first bytes, not its name or the browser's claimed type.
  if (new TextDecoder('latin1').decode(bytes.subarray(0, 5)) !== '%PDF-') throw new AppError('INVALID_INPUT', 'This is not a PDF file. Please upload a PDF.');
}

export async function pdfToChunks(bytes: Uint8Array, budgetMs = READ_MS, origin?: Origin): Promise<{ pages: number; chunks: Chunk[]; details: Details }> {
  assertPdf(bytes);
  const until = Date.now() + budgetMs;
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>>;
  // PDF.js takes ownership of the buffer it is given, so it gets a copy.
  const opening = getDocumentProxy(new Uint8Array(bytes)), slow = () => new AppError('INVALID_INPUT', TOO_SLOW);
  try { pdf = await within(opening, budgetMs); } catch (error) {
    if (error instanceof TooSlow) { opening.then((late) => late.loadingTask.destroy(), () => undefined).catch(() => undefined); throw slow(); }
    const locked = error instanceof Error && error.name === 'PasswordException';
    throw new AppError('INVALID_INPUT', locked ? 'This PDF is password-protected. Remove the password and upload it again.' : 'We could not open this PDF. It may be damaged.');
  }
  try {
    if (pdf.numPages > MAX_PDF_PAGES) throw new AppError('INVALID_INPUT', `This PDF has ${pdf.numPages} pages. We can read up to ${MAX_PDF_PAGES.toLocaleString('en-IN')}. If it is several documents in one, upload only the annual report.`);
    const pages: PageLines[] = [];
    // One page at a time, and each let go of, so that memory does not grow with the number of pages.
    for (let n = 1; n <= pdf.numPages; n += 1) {
      const page = await within(pdf.getPage(n), until - Date.now()), { items } = await within(page.getTextContent(), until - Date.now()), { width, height } = page.getViewport({ scale: 1 });
      // PDF.js can keep the machine to itself, and then no timer runs. So the clock is looked at as well, also after the last page.
      if (Date.now() > until) throw new TooSlow();
      const text = items.map((i) => ('str' in i ? i.str + (i.hasEOL ? '\n' : '') : '')).join('');
      page.cleanup();
      pages.push({ page: n, lines: text.split('\n').map(cleanText).filter(Boolean), wide: width > height * 1.2 });
    }
    const { chunks, details } = readDocument(pages, new Date().toISOString().slice(0, 10), origin);
    if (chunks.reduce((n, c) => n + c.text.length, 0) < 200) throw new AppError('INVALID_INPUT', 'We found no readable text in this PDF. It may be a scan; we cannot read scanned pages yet.');
    return { pages: pdf.numPages, chunks, details };
  } catch (error) { throw error instanceof TooSlow ? slow() : error; } finally { void pdf.loadingTask.destroy().catch(() => undefined); }
}
