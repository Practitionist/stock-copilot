import 'server-only';
import { AppError } from '@/server/lib/errors';
import { log } from '@/server/lib/log';

export type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

/** Server actions answer like our API routes do: a plain message for known refusals, nothing internal otherwise. */
export async function attempt<T>(work: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await work() };
  } catch (error) {
    if (error instanceof AppError) return { ok: false, error: error.message };
    // Redirects (signed out) must reach Next.
    if (typeof error === 'object' && error !== null && 'digest' in error) throw error;
    log.error('action.unhandled', { message: error instanceof Error ? error.name : 'unknown' });
    return { ok: false, error: 'Something went wrong on our side. Please try again.' };
  }
}
