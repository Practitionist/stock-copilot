import 'server-only';
import { env } from '@/server/env';

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
/**
 * `blob`: the browser sends the file straight to private storage, then calls /api/documents/complete.
 * `direct`: the file is posted to /api/documents (local development).
 */
export function uploadMode(): { mode: 'blob' | 'direct'; maxBytes: number; available: boolean } {
  const blob = Boolean(env().BLOB_READ_WRITE_TOKEN);
  return { mode: blob ? 'blob' : 'direct', maxBytes: MAX_UPLOAD_BYTES, available: blob || env().NODE_ENV !== 'production' };
}
/** Files wait here until they are checked. Anything never finished is deleted by the store after a day or two. */
export const incomingFolder = (userId: string) => `incoming/${userId}/`;
