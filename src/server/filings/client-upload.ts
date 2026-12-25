import 'server-only';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { FilingSummary } from '@/contracts';
import { db } from '@/server/db';
import { AppError } from '@/server/lib/errors';
import { log } from '@/server/lib/log';
import { assertTransferLeft, spendTransfer } from '@/server/lib/rate-limit';
import { toFilingSummary } from './list';
import { documentStorage, FileTooLargeError } from './storage';
import { incomingFolder, MAX_UPLOAD_BYTES, uploadMode } from './upload-mode';
import { assertKnownCompany, assertRoomForUpload, ingestUpload } from './uploads';

const TOO_LARGE = 'This file is larger than 20 MB. Please upload a smaller PDF.';
const notFound = () => new AppError('NOT_FOUND', 'We could not find that upload. Please send the file again.');

/** Only the exact shape we hand out, inside the caller's own folder. No other key, however it is written, gets through. */
export function isOwnIncomingPath(userId: string, pathname: string): boolean {
  const folder = incomingFolder(userId);
  return pathname.startsWith(folder) && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$/.test(pathname.slice(folder.length));
}

export const uploadRequestSchema = z.object({ pathname: z.string().max(300), size: z.number().int().positive() });

/**
 * A link that takes one PDF of exactly this size at this address for 30 minutes. The size is part of the signature, so the
 * store refuses any other. When the file has arrived, the browser calls /complete. Until the link ends it could send the
 * file again: before /complete that replaces only the person's own waiting file, and after it the nightly clean-up takes it.
 */
export async function issueUploadUrl(userId: string, { pathname, size }: z.infer<typeof uploadRequestSchema>): Promise<{ url: string }> {
  if (uploadMode().mode !== 'storage') throw new AppError('NOT_CONFIGURED', 'Direct uploads are not available here.');
  if (!isOwnIncomingPath(userId, pathname)) throw new AppError('FORBIDDEN', 'That upload address is not yours.');
  if (size > MAX_UPLOAD_BYTES) throw new AppError('INVALID_INPUT', TOO_LARGE);
  await assertRoomForUpload(userId);
  await assertTransferLeft(userId, size); // counted when it is read back
  const url = await documentStorage().uploadUrl(pathname, size);
  if (!url) throw new Error('This store gives no upload links');
  return { url };
}

/** The same upload always becomes the same document, so a repeated request finds it. */
const documentId = (pathname: string) => `up_${createHash('sha256').update(pathname).digest('hex').slice(0, 24)}`;

/**
 * Checks a file the browser put in storage and turns it into a document. Nothing the browser or the store says
 * about the file is trusted: the bytes are read here, with a cap, and checked again. Safe to call twice.
 */
export async function completeClientUpload(input: { userId: string; pathname: string; title: string; instrumentId: string | null }): Promise<FilingSummary> {
  const { userId, pathname, title, instrumentId } = input;
  // "Not found" rather than "not yours", so nobody learns whether another person's upload exists.
  if (!isOwnIncomingPath(userId, pathname)) throw notFound();
  const id = documentId(pathname);
  const storage = documentStorage();
  const finished = async () => db.filing.findFirst({ where: { id, ownerUserId: userId } });
  const discard = async () => { try { await storage.delete(pathname); } catch { log.warn('upload.incoming_not_deleted', { documentId: id }); } };

  const done = await finished();
  if (done) return toFilingSummary(done);
  await assertKnownCompany(instrumentId);
  let bytes: Uint8Array | null = null;
  try {
    bytes = await storage.get(pathname, MAX_UPLOAD_BYTES, (size) => spendTransfer(userId, size));
  } catch (e) {
    if (!(e instanceof FileTooLargeError)) throw e;
    await discard();
    throw new AppError('INVALID_INPUT', TOO_LARGE);
  }
  if (!bytes) {
    // Another request may have finished it and removed the waiting copy since we looked.
    const winner = await finished();
    if (winner) return toFilingSummary(winner);
    throw notFound();
  }
  let filing: FilingSummary;
  try { filing = await ingestUpload({ userId, instrumentId, title, bytes, id }); } catch (e) {
    // A file we refuse is not kept. Any other failure leaves it, so the person can try again without resending it.
    if (e instanceof AppError && e.code === 'INVALID_INPUT') await discard();
    throw e;
  }
  // When the same file was already saved, the waiting copy stays until the nightly clean-up so a repeat gets the same answer.
  if (filing.id === id) await discard();
  return filing;
}
