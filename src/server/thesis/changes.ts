import 'server-only';
import type { ClaimStatus } from '@/contracts';
import { db } from '@/server/db';
import { limitChangeIn } from './limit-note';

export type TriggerKind = 'limit' | 'created' | 'manual' | 'price' | 'accounts' | 'filing' | 'other';
/** A check that found something different from the one before it, or the first one against a new limit. */
export interface CheckChange { id: string; claimId: string; ordinal: number; text: string; result: Exclude<ClaimStatus, 'UNCHECKED'>; /** Null for a reason's first check. */ before: ClaimStatus | null; explanation: string; checkedAt: string; trigger: { kind: TriggerKind; /** The filing's title, the period of the accounts, or what happened to the limit. */ name: string | null } }

const LIMIT = 100;
interface Row { id: string; claimId: string; ordinal: number; text: string; metricKey: string | null; result: CheckChange['result']; before: ClaimStatus | null; explanation: string; checkedAt: Date; triggerKey: string; filing: string | null; accounts: string | null }

function triggerOf(r: Row): CheckChange['trigger'] {
  const limit = limitChangeIn(r);
  if (limit) return { kind: 'limit', name: limit };
  if (r.filing !== null) return { kind: 'filing', name: r.filing };
  if (r.triggerKey === 'created') return { kind: 'created', name: null };
  if (r.triggerKey.startsWith('manual:')) return { kind: 'manual', name: null };
  if (r.triggerKey.startsWith('price:')) return { kind: 'price', name: null };
  return r.triggerKey.startsWith('statement:') ? { kind: 'accounts', name: r.accounts } : { kind: 'other', name: null };
}

/**
 * When each reason of one thesis changed, newest first, and what set the check off. A check that found no figure
 * changes nothing, as in `nextClaimStatus`, unless it is the reason's first, or the first against a new limit.
 */
export async function listCheckChanges(userId: string, thesisId: string): Promise<CheckChange[]> {
  const rows = await db.$queryRaw<Row[]>`
    WITH mine AS (
      SELECT k.id, k.claim_id, c.ordinal, c.text, c.metric_key, k.result, k.explanation, k.checked_at, k.trigger_key, position('limit:' || k.claim_id || ':' IN k.trigger_key) > 0 AS moved, row_number() OVER (PARTITION BY c.id ORDER BY k.checked_at, k.id) AS n
      FROM thesis_checks k JOIN thesis_claims c ON c.id = k.claim_id JOIN theses t ON t.id = c.thesis_id
      WHERE t.id = ${thesisId} AND t.user_id = ${userId}
    ), told AS (
      SELECT *, lag(result) OVER (PARTITION BY claim_id ORDER BY checked_at, id) AS before FROM mine WHERE result <> 'NO_DATA' OR n = 1 OR moved
    )
    SELECT k.id, k.claim_id AS "claimId", k.ordinal, k.text, k.metric_key AS "metricKey", k.result, k.before, k.explanation, k.checked_at AS "checkedAt", k.trigger_key AS "triggerKey", f.title AS filing, s.fiscal_label AS accounts
    FROM told k
    LEFT JOIN filings f ON f.id = k.trigger_key AND (f.owner_user_id IS NULL OR f.owner_user_id = ${userId})
    LEFT JOIN statement_periods s ON s.id = CASE WHEN k.trigger_key LIKE 'statement:%' THEN substr(k.trigger_key, 11) END
    WHERE k.before IS DISTINCT FROM k.result OR k.moved ORDER BY k.checked_at DESC, k.ordinal LIMIT ${LIMIT}`;
  return rows.map((r) => ({ id: r.id, claimId: r.claimId, ordinal: r.ordinal, text: r.text, result: r.result, before: r.before, explanation: r.explanation, checkedAt: r.checkedAt.toISOString(), trigger: triggerOf(r) }));
}
