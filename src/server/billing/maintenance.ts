import 'server-only';
import { db } from '@/server/db';
import { expireRemaining } from './ledger';
import { inTransaction, lockUser } from './lock';
import { RENEWAL_GRACE_MS } from './subscriptions';

export interface LedgerMismatch { grantId: string; remaining: number; expected: number }

/** remaining must equal amount + the sum of every ledger entry. Anything returned here is a bug to investigate, never to auto-correct. */
export async function reconcileLedger(): Promise<LedgerMismatch[]> {
  return db.$queryRaw<LedgerMismatch[]>`
    SELECT g.id AS "grantId", g.remaining, (g.amount + COALESCE(SUM(e.delta), 0))::int AS expected
    FROM credit_grants g LEFT JOIN usage_entries e ON e.grant_id = g.id
    GROUP BY g.id HAVING g.remaining <> g.amount + COALESCE(SUM(e.delta), 0)
    ORDER BY g.id LIMIT 500`;
}

/** Nightly: records expiry in the ledger and closes finished subscriptions. Access itself never waits for this. */
export async function runBillingMaintenance(now = new Date(), batch = 500) {
  const expired = await db.creditGrant.findMany({ where: { expiresAt: { lte: now }, remaining: { gt: 0 } }, select: { id: true, userId: true }, orderBy: { expiresAt: 'asc' }, take: batch });
  for (const g of expired) {
    await inTransaction(async (tx) => { if (await lockUser(tx, g.userId)) await expireRemaining(tx, { id: g.id }, 'expired'); });
  }
  const { count: subscriptions } = await db.subscription.updateMany({
    where: { OR: [
      { status: 'CANCELLED', currentPeriodEnd: { lte: now } },
      { status: { in: ['ACTIVE', 'PAST_DUE'] }, razorpayId: null, currentPeriodEnd: { lte: now } },
      { status: { in: ['ACTIVE', 'PAST_DUE'] }, currentPeriodEnd: { lte: new Date(now.getTime() - RENEWAL_GRACE_MS) } },
      // Abandoned checkouts.
      { status: 'PENDING', createdAt: { lte: new Date(now.getTime() - 7 * 86_400_000) } },
    ] }, data: { status: 'EXPIRED' },
  });
  return { grantsExpired: expired.length, subscriptionsClosed: subscriptions, mismatches: (await reconcileLedger()).length };
}
