import 'server-only';
import type { Prisma } from '@/generated/prisma/client';
import { db, type Tx } from '@/server/db';

/**
 * A run can outlive its user. Erasing an account keeps the run row for the processing log but clears
 * its text and its userId, so nothing may be written back by run id alone. Every write goes through
 * here and applies only while the run still belongs to whoever started it (null for shared work).
 */
export interface RunRef { id: string; userId: string | null }
export const OPEN = ['QUEUED', 'RUNNING', 'VALIDATING'] as const;
export const isOpenStatus = (status: string) => (OPEN as readonly string[]).includes(status);

/** Postgres re-checks the condition after waiting for a lock, so an erasure in progress always wins. */
export async function writeRun(ref: RunRef, data: Prisma.AiRunUpdateManyMutationInput, { onlyOpen = false, tx = db }: { onlyOpen?: boolean; tx?: Tx | typeof db } = {}): Promise<boolean> {
  const { count } = await tx.aiRun.updateMany({ where: { id: ref.id, userId: ref.userId, ...(onlyOpen ? { status: { in: [...OPEN] } } : {}) }, data });
  return count > 0;
}

/** Holds the run row until the transaction ends. False when the run no longer belongs to this user. */
export async function lockRun(tx: Tx, ref: RunRef): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM ai_runs WHERE id = ${ref.id} AND user_id IS NOT DISTINCT FROM ${ref.userId} FOR UPDATE`;
  return rows.length > 0;
}

const POLL_MS = 1500;
/** Aborts the work when the run is cancelled from elsewhere, or its user erased the account. */
export function watchRun(ref: RunRef, controller: AbortController, pollMs = POLL_MS): () => void {
  const timer = setInterval(() => {
    db.aiRun.count({ where: { id: ref.id, userId: ref.userId, status: { in: [...OPEN] } } })
      .then((n) => { if (n === 0) controller.abort(); })
      .catch(() => undefined); // a database blip must not stop a good run
  }, pollMs);
  timer.unref();
  return () => clearInterval(timer);
}
