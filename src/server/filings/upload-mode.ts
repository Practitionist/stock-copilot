import 'server-only';
import { MAX_UPLOAD_BYTES } from '@/lib/upload-limit';
import { env } from '@/server/env';

/**
 * `storage`: the browser sends the file straight to private storage, then calls /api/documents/complete.
 * `direct`: the file is posted to /api/documents (local development).
 */
export function uploadMode(): { mode: 'storage' | 'direct'; maxBytes: number; available: boolean } {
  const { STORAGE_ENDPOINT, NODE_ENV } = env();
  const storage = Boolean(STORAGE_ENDPOINT); // env() makes sure the other four are set too
  return { mode: storage ? 'storage' : 'direct', maxBytes: MAX_UPLOAD_BYTES, available: storage || NODE_ENV !== 'production' };
}
/** Files wait here until they are checked. The nightly job deletes anything still here after a day. */
export const incomingFolder = (userId: string) => `incoming/${userId}/`;
