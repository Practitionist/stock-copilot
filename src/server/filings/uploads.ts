import 'server-only';
import { createHash } from 'node:crypto';
import type { FilingSummary } from '@/contracts';
import { Prisma } from '@/generated/prisma/client';
import { MAX_UPLOAD_BYTES } from '@/lib/upload-limit';
import { db } from '@/server/db';
import { AppError } from '@/server/lib/errors';
import { spendPart, spendTransfer } from '@/server/lib/rate-limit';
import { removeSourceQuotes } from '@/server/privacy/deleted-source';
import { cleanText } from './html';
import { toFilingSummary } from './list';
import { pdfToChunks } from './pdf';
import { incomingFolder, uploadMode } from './upload-mode';
import { documentStorage } from './storage';

const MAX_DOCUMENTS = 100;
export async function assertRoomForUpload(userId: string): Promise<void> {
  if ((await db.filing.count({ where: { ownerUserId: userId } })) >= MAX_DOCUMENTS) throw new AppError('PLAN_LIMIT', `You can keep up to ${MAX_DOCUMENTS} documents. Delete one to add another.`);
}

export async function assertKnownCompany(instrumentId: string | null): Promise<void> {
  if (instrumentId && !(await db.instrument.findUnique({ where: { id: instrumentId }, select: { id: true } }))) throw new AppError('INVALID_INPUT', 'We do not know that company. Please choose it from the list.');
}

export interface UploadInput { userId: string; instrumentId: string | null; title: string; bytes: Uint8Array; /** Chosen by the caller when a repeated request must find the same document. */ id?: string }
export async function ingestUpload(input: UploadInput): Promise<FilingSummary> {
  const { userId, instrumentId, bytes } = input;
  const title = cleanText(input.title).slice(0, 200) || 'Untitled document';
  await assertKnownCompany(instrumentId);
  const contentHash = createHash('sha256').update(bytes).digest('hex');
  const externalId = `${userId}:${contentHash}`;
  const already = await db.filing.findUnique({ where: { source_externalId: { source: 'upload', externalId } } });
  if (already) return toFilingSummary(already);
  await assertRoomForUpload(userId);

  const { chunks } = await pdfToChunks(bytes);
  const storage = documentStorage();
  const storageKey = `uploads/${userId}/${contentHash}.pdf`;
  await storage.put(storageKey, bytes, 'application/pdf');
  try {
    const filing = await db.$transaction(async (tx) => {
      const row = await tx.filing.create({ data: { ...(input.id ? { id: input.id } : {}), instrumentId, ownerUserId: userId, type: 'OTHER', title, storageKey, contentHash, byteSize: bytes.byteLength, externalId, source: 'upload', licence: 'USER', status: 'INDEXED' } });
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
    await storage.delete(storageKey).catch(() => undefined);
    throw error;
  }
}

/** Removes the stored file first: if that fails the row stays, so the file is never orphaned out of reach. */
export async function deleteUpload(userId: string, filingId: string): Promise<void> {
  const filing = await db.filing.findFirst({ where: { id: filingId, ownerUserId: userId } });
  if (!filing) throw new AppError('NOT_FOUND', 'We could not find that document.');
  if (filing.storageKey) await documentStorage().delete(filing.storageKey);
  await db.$transaction(async (tx) => {
    // Saved answers and thesis checks may quote it. The quotes go with the document.
    await removeSourceQuotes(tx, userId, filing);
    await tx.filing.deleteMany({ where: { id: filingId, ownerUserId: userId } });
  }, { timeout: 60_000 });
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
  await spendPart(userId, to - from);
  const bytes = await documentStorage().getPart(filing.storageKey, from, to);
  if (!bytes) throw new AppError('NOT_FOUND', 'We could not find that document.');
  return { bytes, size: filing.byteSize };
}
