import 'server-only';
import { createHash } from 'node:crypto';
import { handleUpload } from '@vercel/blob/client';
import { z } from 'zod';
import type { FilingSummary } from '@/contracts';
import { db } from '@/server/db';
import { env } from '@/server/env';
import { AppError } from '@/server/lib/errors';
import { log } from '@/server/lib/log';
import { toFilingSummary } from './list';
import { documentStorage, FileTooLargeError } from './storage';
import { incomingFolder, MAX_UPLOAD_BYTES } from './upload-mode';
import { assertKnownCompany, assertRoomForUpload, ingestUpload } from './uploads';

const TOKEN_LIFETIME_MS = 30 * 60_000;
const TOO_LARGE = 'This file is larger than 20 MB. Please upload a smaller PDF.';
const notFound = () => new AppError('NOT_FOUND', 'We could not find that upload. Please send the file again.');

/** Only the exact shape we hand out, inside the caller's own folder. No other key, however it is written, gets through. */
export function isOwnIncomingPath(userId: string, pathname: string): boolean {
  const folder = incomingFolder(userId);
  return pathname.startsWith(folder) && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$/.test(pathname.slice(folder.length));
}

/**
 * What `upload()` from @vercel/blob/client posts. The SDK can also call back when an upload finishes; we do not
 * use that, because it does not reach local or protected deployments. The browser calls /complete instead.
 */
export const tokenRequestSchema = z.object({
  type: z.literal('blob.generate-client-token'),
  payload: z.object({ pathname: z.string().max(300), multipart: z.boolean().default(false), clientPayload: z.string().max(1000).nullish().transform((v) => v ?? null) }),
});

export async function issueUploadToken(userId: string, request: Request, body: z.infer<typeof tokenRequestSchema>): Promise<{ type: 'blob.generate-client-token'; clientToken: string }> {
  const token = env().BLOB_READ_WRITE_TOKEN;
  if (!token) throw new AppError('NOT_CONFIGURED', 'Direct uploads are not available here.');
  if (!isOwnIncomingPath(userId, body.payload.pathname)) throw new AppError('FORBIDDEN', 'That upload address is not yours.');
  await assertRoomForUpload(userId);
  const result = await handleUpload({
    token, request, body,
    onBeforeGenerateToken: async () => ({ allowedContentTypes: ['application/pdf'], maximumSizeInBytes: MAX_UPLOAD_BYTES, addRandomSuffix: false, allowOverwrite: false, ttlDays: 1, validUntil: Date.now() + TOKEN_LIFETIME_MS }),
  });
  if (result.type !== 'blob.generate-client-token') throw new Error('Unexpected answer from the storage SDK');
  return result;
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
    const size = await storage.size(pathname);
    if (size !== null && size > MAX_UPLOAD_BYTES) throw new FileTooLargeError();
    if (size !== null) bytes = await storage.get(pathname, MAX_UPLOAD_BYTES);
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
  // When the same file was already saved, the waiting copy stays until it expires so a repeat gets the same answer.
  if (filing.id === id) await discard();
  return filing;
}
