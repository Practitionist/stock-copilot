import 'server-only';
import { createHash } from 'node:crypto';
import type { FilingSummary } from '@/contracts';
import { Prisma } from '@/generated/prisma/client';
import { MAX_UPLOAD_BYTES } from '@/lib/upload-limit';
import { db } from '@/server/db';
import { AppError } from '@/server/lib/errors';
import { spendPart, spendTransfer } from '@/server/lib/rate-limit';
import { searchInstruments } from '@/server/market/instruments';
import { bare } from '@/server/market/search-rank';
import { removeSource } from '@/server/privacy/deleted-source';
import { cleanText } from './html';
import { toFilingSummary } from './list';
import { pdfToChunks } from './pdf';
import { openingOf } from './read/opening';
import { titleFor } from './read/recognise';
import { readSaid } from './said/extract';
import { findWarnings } from './warnings/find';
import { incomingFolder, uploadMode } from './upload-mode';
import { documentStorage } from './storage';

const MAX_DOCUMENTS = 100;
export async function assertRoomForUpload(userId: string): Promise<void> {
  if ((await db.filing.count({ where: { ownerUserId: userId } })) >= MAX_DOCUMENTS) throw new AppError('PLAN_LIMIT', `You can keep up to ${MAX_DOCUMENTS} documents. Delete one to add another.`);
}

export async function assertKnownCompany(instrumentId: string | null): Promise<void> {
  if (instrumentId && !(await db.instrument.findUnique({ where: { id: instrumentId }, select: { id: true } }))) throw new AppError('INVALID_INPUT', 'We do not know that company. Please choose it from the list.');
}

export interface UploadInput { userId: string; instrumentId: string | null; title: string; bytes: Uint8Array; /** Chosen by the caller when a repeated request must find the same document. */ id?: string; /** The link it was read from. Then only its text is kept, not the file. */ sourceUrl?: string }
export const hashOf = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
/** The one company of our list with this name, however "Limited" is written. */
async function listed(name: string, country: 'IN' | 'US'): Promise<string | null> {
  const same = (await searchInstruments(name.replace(/\s+(?:Limited|Ltd\.?|Inc\.?|Corporation|PLC)$/i, ''), { country, limit: 5 })).filter((i) => bare(i.name) === bare(name));
  return same.length === 1 ? same[0].id : null;
}
const date = (d: string | null) => (d ? new Date(`${d}T00:00:00Z`) : null);
export async function ingestUpload(input: UploadInput): Promise<FilingSummary> {
  const { userId, bytes, sourceUrl } = input;
  const given = cleanText(input.title).slice(0, 200);
  await assertKnownCompany(input.instrumentId);
  const contentHash = hashOf(bytes);
  const externalId = `${userId}:${contentHash}`;
  const already = await db.filing.findUnique({ where: { source_externalId: { source: 'upload', externalId } } });
  if (already) return toFilingSummary(already);
  await assertRoomForUpload(userId);

  const { chunks, details } = await pdfToChunks(bytes, undefined, { site: sourceUrl ? new URL(sourceUrl).hostname : null, file: given });
  // What the person chose stands. Otherwise the document says whose it is, and they can correct that.
  const instrumentId = input.instrumentId ?? (details.company ? await listed(details.company, 'IN') ?? await listed(details.company, 'US') : null);
  // "q2fy27-earnings-transcript" is the name of a file, not one a person gave.
  const title = (/\s/.test(given) ? given : titleFor(details)?.slice(0, 200) ?? given) || 'Untitled document';
  const known = { type: details.type, companyName: details.company, periodEnd: date(details.periodEnd), filedAt: date(details.date), opening: openingOf(details.type, chunks), said: readSaid(details.type, chunks), ...(details.type === 'ANNUAL_REPORT' ? { warnings: findWarnings(chunks) } : {}) };
  const storage = sourceUrl ? null : documentStorage();
  const storageKey = `uploads/${userId}/${contentHash}.pdf`;
  await storage?.put(storageKey, bytes, 'application/pdf');
  try {
    const filing = await db.$transaction(async (tx) => {
      const row = await tx.filing.create({ data: { ...(input.id ? { id: input.id } : {}), instrumentId, ownerUserId: userId, ...known, title, storageKey: storage ? storageKey : null, sourceUrl: sourceUrl ?? null, contentHash, byteSize: bytes.byteLength, externalId, source: 'upload', licence: 'USER', status: 'INDEXED' } });
      await tx.documentChunk.createMany({ data: chunks.map((c) => ({ filingId: row.id, ...c })) });
      return row;
    }, { timeout: 60_000 });
    return toFilingSummary(filing);
  } catch (error) {
    // The same file sent twice at once: the other request owns the stored copy, so keep it.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const winner = await db.filing.findUnique({ where: { source_externalId: { source: 'upload', externalId } } });
      if (winner) return toFilingSummary(winner);
    }
    await storage?.delete(storageKey).catch(() => undefined);
    throw error;
  }
}

/** All or nothing: the file goes last, before the rows are let go. If either fails the document is still there, and deleting it again works. */
export async function deleteUpload(userId: string, filingId: string): Promise<void> {
  const filing = await db.filing.findFirst({ where: { id: filingId, ownerUserId: userId } });
  if (!filing) throw new AppError('NOT_FOUND', 'We could not find that document.');
  // The file of a link may be on its way into storage at this moment, to check figures against. It goes too.
  const onItsWay = !filing.storageKey && filing.sourceUrl && uploadMode().available ? `uploads/${userId}/${filing.contentHash}.pdf` : null;
  await db.$transaction(async (tx) => {
    // Saved answers and thesis checks may quote it. Whatever rests on it goes with the document.
    await removeSource(tx, userId, filing);
    await tx.filing.deleteMany({ where: { id: filingId, ownerUserId: userId } });
    if (filing.storageKey) await documentStorage().delete(filing.storageKey);
  }, { timeout: 60_000 });
  if (onItsWay) await documentStorage().delete(onItsWay);
}

/** For account erasure: the database cascade removes rows but cannot reach stored files. */
export async function deleteAllUploads(userId: string): Promise<number> {
  const filings = await db.filing.findMany({ where: { ownerUserId: userId }, select: { id: true } });
  for (const f of filings) await deleteUpload(userId, f.id);
  // Files sent to storage but never finished have no row; they are found by folder.
  if (uploadMode().mode === 'storage') await documentStorage().deleteFolder(incomingFolder(userId));
  return filings.length;
}

/** Storage keeps a file that was sent but never finished for ever, so the nightly job removes it after a day. */
export const purgeAbandonedUploads = async (now: Date): Promise<number> => (uploadMode().mode === 'storage' ? documentStorage().purgeIncoming(new Date(now.getTime() - 86_400_000)) : 0);

export async function readUpload(userId: string, filingId: string): Promise<{ title: string; bytes: Uint8Array }> {
  const filing = await db.filing.findFirst({ where: { id: filingId, ownerUserId: userId } });
  if (filing?.storageKey) await spendTransfer(userId, filing.byteSize ?? MAX_UPLOAD_BYTES);
  const bytes = filing?.storageKey ? await documentStorage().get(filing.storageKey) : null;
  if (!filing || !bytes) throw new AppError('NOT_FOUND', 'We could not find that document.');
  return { title: filing.title, bytes };
}

/** One part of a person's own file, for showing a page without sending all of it. Null when the file has no such part. */
export async function readUploadPart(userId: string, filingId: string, from: number, last: number): Promise<{ bytes: Uint8Array; size: number } | null> {
  const filing = await db.filing.findFirst({ where: { id: filingId, ownerUserId: userId }, select: { storageKey: true, byteSize: true } });
  if (!filing?.storageKey || !filing.byteSize) throw new AppError('NOT_FOUND', 'We could not find that document.');
  if (from > last || from >= filing.byteSize) return null;
  const to = Math.min(last + 1, filing.byteSize);
  const bytes = await documentStorage().getPart(filing.storageKey, from, to, (sent) => spendPart(userId, sent));
  if (!bytes) throw new AppError('NOT_FOUND', 'We could not find that document.');
  return { bytes, size: filing.byteSize };
}
