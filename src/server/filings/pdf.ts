import 'server-only';
import { extractText, getDocumentProxy } from 'unpdf';
import { AppError } from '@/server/lib/errors';
import { chunkBlocks, type Block, type Chunk } from './chunk';
import { cleanText } from './html';
import { MAX_UPLOAD_BYTES } from './upload-mode';

export const MAX_PDF_BYTES = MAX_UPLOAD_BYTES;
export const MAX_PDF_PAGES = 600;

export function assertPdf(bytes: Uint8Array): void {
  if (bytes.byteLength > MAX_PDF_BYTES) throw new AppError('INVALID_INPUT', 'This file is larger than 20 MB. Please upload a smaller PDF.');
  // The file's own first bytes, not its name or the browser's claimed type.
  if (new TextDecoder('latin1').decode(bytes.subarray(0, 5)) !== '%PDF-') throw new AppError('INVALID_INPUT', 'This is not a PDF file. Please upload a PDF.');
}

export async function pdfToChunks(bytes: Uint8Array): Promise<{ pages: number; chunks: Chunk[] }> {
  assertPdf(bytes);
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>>;
  // PDF.js takes ownership of the buffer it is given, so it gets a copy.
  try { pdf = await getDocumentProxy(new Uint8Array(bytes)); } catch (error) {
    const locked = error instanceof Error && error.name === 'PasswordException';
    throw new AppError('INVALID_INPUT', locked ? 'This PDF is password-protected. Remove the password and upload it again.' : 'We could not open this PDF. It may be damaged.');
  }
  try {
    if (pdf.numPages > MAX_PDF_PAGES) throw new AppError('INVALID_INPUT', `This PDF has ${pdf.numPages} pages. The limit is ${MAX_PDF_PAGES}.`);
    const { text } = await extractText(pdf, { mergePages: false });
    const blocks = text.flatMap((page, i) => page.split('\n').map(cleanText).filter(Boolean).map((line): Block => ({ kind: 'text', text: line, page: i + 1 })));
    const chunks = chunkBlocks(blocks);
    if (chunks.reduce((n, c) => n + c.text.length, 0) < 200) throw new AppError('INVALID_INPUT', 'We found no readable text in this PDF. It may be a scan; we cannot read scanned pages yet.');
    return { pages: pdf.numPages, chunks };
  } finally { await pdf.cleanup().catch(() => undefined); }
}
