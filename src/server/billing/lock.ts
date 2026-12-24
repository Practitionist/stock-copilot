import 'server-only';
import { db, type Tx } from '@/server/db';

/** All balance changes for one person happen one at a time. This lock still allows other tables to reference the user row. */
export async function lockUser(tx: Tx, userId: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM better_auth_users WHERE id = ${userId} FOR NO KEY UPDATE`;
  return rows.length === 1;
}
/** Waiting for the lock is expected, so allow more than Prisma's two-second default. */
export const inTransaction = <T>(work: (tx: Tx) => Promise<T>) => db.$transaction(work, { maxWait: 15_000, timeout: 20_000 });
