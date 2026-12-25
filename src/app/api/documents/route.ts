import { filingService, listUploads, uploadMode } from '@/server/filings';
import { MAX_UPLOAD_BYTES, TOO_LARGE } from '@/lib/upload-limit';
import { incomingFolder } from '@/server/filings/upload-mode';
import { AppError } from '@/server/lib/errors';
import { route } from '@/server/lib/route';

export const maxDuration = 300;

export const GET = route({ access: 'session' }, async ({ user }) => ({ documents: await listUploads(user.id), upload: { ...uploadMode(), pathPrefix: incomingFolder(user.id) } }));

/** For `direct` mode. Vercel caps request bodies at 4.5 MB, so production uses `storage` mode. Multipart form: `file` (PDF), optional `title` and `instrumentId`. */
export const POST = route({ access: 'session', limit: { max: 20, windowSec: 3600 } }, async ({ req, user }) => {
  // Checked before the body is read, so an oversized upload is not held in memory.
  if (Number(req.headers.get('content-length') ?? 0) > MAX_UPLOAD_BYTES + 64 * 1024) throw new AppError('INVALID_INPUT', TOO_LARGE);
  const form = await req.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File)) throw new AppError('INVALID_INPUT', 'Choose a PDF file to upload.');
  if (file.size > MAX_UPLOAD_BYTES) throw new AppError('INVALID_INPUT', TOO_LARGE);
  const title = form?.get('title');
  const instrumentId = form?.get('instrumentId');
  const document = await filingService.ingestUpload({
    userId: user.id, instrumentId: typeof instrumentId === 'string' && instrumentId ? instrumentId : null,
    title: typeof title === 'string' && title.trim() ? title : file.name.replace(/\.pdf$/i, ''), bytes: new Uint8Array(await file.arrayBuffer()),
  });
  return Response.json({ document }, { status: 201, headers: { 'cache-control': 'private, no-store' } });
});
