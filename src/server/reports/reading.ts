import 'server-only';
import { WITHOUT_ACCOUNTS } from './held';
import { getDocumentProxy } from 'unpdf';
import type { ReadReport } from '@/contracts';
import { openByRange, type RangeSource } from '@/lib/pdf-ranges';
import { Prisma } from '@/generated/prisma/client';
import { MAX_UPLOAD_BYTES } from '@/lib/upload-limit';
import { db, type Tx } from '@/server/db';
import { keepFile } from '@/server/filings/documents';
import { MAX_PDF_PAGES } from '@/server/filings/pdf';
import { documentStorage } from '@/server/filings/storage';
import { AppError } from '@/server/lib/errors';
import { log } from '@/server/lib/log';
import { spendPart, spendTransfer } from '@/server/lib/rate-limit';
import { TooSlow, within } from '@/server/lib/within';
import { pagesToRead } from './find-pages';
import { suggestLabels } from './label-help';
import type { PageText } from './read/layout';
import { pageText, type PdfDocument } from './read/pdf-pages';
import { readReport } from './read/read';

/** Longer than a reading may take. After this another attempt may start, so a server that died leaves nothing stuck. */
export const LEASE_MS = 3 * 60_000;
const READ_MS = 75_000;
const PAGE_MS = 15_000;
const MAX_ATTEMPTS = 5;
/** Only the likely pages are fetched: 2 to 8 MB of real reports of 8 to 47 MB. Paid for before the reading starts. What goes beyond it is paid for as it comes. */
const MOST_READ = 8 * 1024 * 1024;

const say = (message: string) => new AppError('INVALID_INPUT', message);
const NOT_FOUND_TEXT = 'We could not find a balance sheet, profit and loss or cash flow statement that we can read in this document. If those pages are scans, we cannot read them yet. A PDF from the company’s investor relations page usually has text in it.';

/** Reads only the pages that look like statements. The stored text says which, so a report of 1,000 pages costs no more than a short one. */
export async function readStatements(file: Uint8Array | RangeSource, wanted: readonly number[], budgetMs = READ_MS): Promise<ReadReport> {
  const until = Date.now() + budgetMs;
  const slow = () => say('This PDF takes too long to read. It may be damaged or unusually complex.');
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>>, lost: { reason: unknown } | null = null;
  try { pdf = await within(file instanceof Uint8Array ? getDocumentProxy(new Uint8Array(file)) : openByRange({ ...file, onLost: (reason) => { lost = { reason }; } }) as ReturnType<typeof getDocumentProxy>, budgetMs); } catch (e) { throw e instanceof TooSlow ? slow() : e instanceof AppError ? e : say('We could not open this PDF. It may be damaged.'); }
  try {
    if (pdf.numPages > MAX_PDF_PAGES) throw say(`This PDF has more than ${MAX_PDF_PAGES.toLocaleString('en-IN')} pages.`);
    const pages: PageText[] = [];
    let skipped = 0;
    for (const n of wanted.filter((p) => p >= 1 && p <= pdf.numPages)) {
      if (Date.now() > until) throw slow();
      try { pages.push(await within(pageText(pdf as unknown as PdfDocument, n), Math.min(PAGE_MS, until - Date.now()))); } catch { if (lost) throw (lost as { reason: unknown }).reason; skipped += 1; }
    }
    const read = readReport(pages);
    if (skipped) read.notes.push(`${skipped} ${skipped === 1 ? 'page' : 'pages'} could not be read and ${skipped === 1 ? 'was' : 'were'} skipped.`);
    return read;
  } finally { void pdf.loadingTask.destroy().catch(() => undefined); }
}

/** Takes the reading for this document, unless one is running. Null when it is running or done. */
async function claim(on: Tx, filingId: string, again: boolean): Promise<number | null> {
  const [row] = await on.$queryRaw<{ attempts: number }[]>`
    INSERT INTO report_reads (filing_id, status) VALUES (${filingId}, 'READING')
    ON CONFLICT (filing_id) DO UPDATE SET status = 'READING', error = NULL, started_at = now(), updated_at = now(), attempts = report_reads.attempts + 1
      WHERE (report_reads.status = 'READING' AND report_reads.started_at < ${new Date(Date.now() - LEASE_MS)}) OR (report_reads.status = 'FAILED' AND ${again})
    RETURNING attempts`;
  return row?.attempts ?? null;
}
/** Written only by the attempt that holds the document, and never over something the person already corrected. */
const finish = (filingId: string, attempts: number, data: Prisma.ReportReadUpdateManyMutationInput) => db.reportRead.updateMany({ where: { filingId, attempts, status: 'READING' }, data });

/**
 * Finds the statements in an uploaded report and keeps them as a proposal. Safe to ask again: a finished reading is left
 * alone, a running one is not started twice, and one whose server died is taken over after a few minutes.
 */
export async function startReading(userId: string, filingId: string, instrumentId?: string): Promise<void> {
  const filing = await db.filing.findFirst({ where: { id: filingId, ownerUserId: userId, source: 'upload' }, include: { instrument: true } });
  if (!filing || (!filing.storageKey && !filing.sourceUrl)) throw new AppError('NOT_FOUND', 'We could not find that document.');
  let company = filing.instrument;
  if (!company) {
    if (!instrumentId) throw say('Choose the company this report belongs to first.');
    company = await db.instrument.findUnique({ where: { id: instrumentId } });
    if (!company) throw say('We do not know that company. Please choose it from the list.');
    await db.filing.updateMany({ where: { id: filingId, ownerUserId: userId, instrumentId: null }, data: { instrumentId } });
  }
  if (!(await db.instrument.count({ where: { AND: [{ id: company.id }, WITHOUT_ACCOUNTS] } }))) throw say('We already have the accounts of this company from its own filings, so charts use those. You can still ask about this document.');
  const prepaid = Math.min(filing.byteSize ?? MAX_UPLOAD_BYTES, MOST_READ);
  // Together: a request that gets no turn costs nothing, and one that is refused leaves the report as it was.
  const attempts = await db.$transaction(async (tx) => {
    const turn = await claim(tx, filingId, true);
    if (turn !== null && turn <= MAX_ATTEMPTS) await spendTransfer(userId, prepaid, tx);
    return turn;
  }, { maxWait: 10_000 });
  if (attempts === null) return;
  if (attempts > MAX_ATTEMPTS) { await finish(filingId, attempts, { status: 'FAILED', error: 'We tried several times and could not read this document. Delete it and upload another copy to try again.' }); return; }
  try {
    const chunks = await db.documentChunk.findMany({ where: { filingId, page: { not: null } }, orderBy: { ordinal: 'asc' }, select: { page: true, text: true } });
    const pages = [...Map.groupBy(chunks, (c) => c.page!)].map(([page, list]) => ({ page, text: list.map((c) => c.text).join('\n') }));
    const wanted = pagesToRead(pages);
    if (!wanted.length) throw say(NOT_FOUND_TEXT);
    // The page is shown beside each figure, so from here on the file of a linked document is kept. Fetching it is charged there, reading it from our store here.
    const key = filing.storageKey ?? await keepFile(userId, filing), gone = () => say('The file is no longer in our storage. Please upload it again.');
    let paid = prepaid;
    const pay = async (bytes: number) => { const over = bytes - paid; paid = Math.max(0, paid - bytes); if (over > 0) await spendPart(userId, over); };
    const part = async (from: number, to: number) => { const bytes = await documentStorage().getPart(key, from, to, pay); if (!bytes) throw gone(); return bytes; };
    let file: Uint8Array | RangeSource | null = filing.byteSize ? { size: filing.byteSize, read: part } : null;
    file ??= await documentStorage().get(key, MAX_UPLOAD_BYTES, pay);
    if (!file) throw gone();
    const found = await readStatements(file, wanted);
    if (found.entityType === 'INSURER') throw say('This looks like the report of an insurance company. We cannot read their accounts yet.');
    if (!found.tables.length) throw say(found.notes.length ? `${NOT_FOUND_TEXT} ${found.notes.join(' ')}` : NOT_FOUND_TEXT);
    const read = await suggestLabels(found, { userId, filingId, instrumentId: company.id }).catch(() => found);
    await finish(filingId, attempts, { status: 'REVIEW', read: read as unknown as Prisma.InputJsonValue, edits: {}, revision: { increment: 1 } });
  } catch (e) {
    const known = e instanceof AppError;
    if (!known) log.error('report.read_failed', { filingId, error: e instanceof Error ? e.name : 'unknown' });
    await finish(filingId, attempts, { status: 'FAILED', error: known ? e.message : 'Something went wrong on our side while reading this document. Please try again.' });
  }
}
