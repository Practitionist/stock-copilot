import { getDocumentProxy, getResolvedPDFJS } from 'unpdf';
import type { PDFDocumentProxy } from 'unpdf/pdfjs';

/** `read` gives the bytes from `from` up to, not including, `to`. */
export interface RangeSource { size: number; read(from: number, to: number): Promise<Uint8Array>; /** Told when a piece could not be had, so that pages which then fail are not taken for bad pages. */ onLost?(e: unknown): void }
/** Measured on reports of 8 to 47 MB: smaller pieces mean many more requests, larger ones twice the data. */
export const PIECE = 256 * 1024;

/**
 * Opens a PDF without fetching all of it: PDF.js asks for the pieces it needs. Showing six pages of a report of 47 MB takes
 * 3 MB, and reading its 59 likely pages 5 MB. A piece that cannot be had, twice, closes the document, so nobody waits for ever.
 */
export async function openByRange(source: RangeSource): Promise<PDFDocumentProxy> {
  const { PDFDataRangeTransport } = await getResolvedPDFJS();
  const read = (from: number, to: number) => source.read(from, Math.min(to, source.size)).catch(() => source.read(from, Math.min(to, source.size)));
  let opened: PDFDocumentProxy | null = null, stop: (e: unknown) => void = () => undefined;
  const failed = new Promise<never>((_, reject) => { stop = reject; });
  failed.catch(() => undefined);
  const first = await read(0, PIECE);
  let lost = false;
  class Pieces extends PDFDataRangeTransport {
    override requestDataRange(from: number, to: number) {
      // unpdf lets go of a document that fails to open, but not of one that waits. Zeros in place of what is missing make it fail.
      const giveUp = () => { if (opened) void opened.loadingTask.destroy(); else this.onDataRange(from, new Uint8Array(Math.min(to, source.size) - from)); };
      if (lost) return giveUp();
      read(from, to).then((bytes) => this.onDataRange(from, bytes), (e: unknown) => { if (!lost) source.onLost?.(e); lost = true; stop(e); giveUp(); });
    }
  }
  const opening = getDocumentProxy({ range: new Pieces(source.size, first), rangeChunkSize: PIECE, disableAutoFetch: true, disableStream: true }) as Promise<PDFDocumentProxy>;
  opening.then((pdf) => { if (lost) void pdf.loadingTask.destroy(); }, () => undefined);
  opened = await Promise.race([opening, failed]);
  return opened;
}
