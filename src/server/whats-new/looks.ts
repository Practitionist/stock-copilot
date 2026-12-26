import 'server-only';
import { db } from '@/server/db';
import { stateSchema, type State } from './state';

/** A page that is opened again within this time belongs to the same visit, so what it showed is still there after a reload. */
export const VISIT_MS = 4 * 3_600_000;
export interface Base { state: State; at: Date }

/** What to compare each company with: the visit before this one. Null for a company that was shown in this visit for the first time. */
export async function basesOf(userId: string, now: Date): Promise<Map<string, Base | null>> {
  const rows = await db.companyLook.findMany({ where: { userId } });
  return new Map(rows.flatMap((r): [string, Base | null][] => {
    const over = now.getTime() - r.visitAt.getTime() > VISIT_MS, read = stateSchema.safeParse(over ? r.state : r.before), at = over ? r.visitAt : r.beforeAt;
    // A record of an older shape counts as none, so the newest year is shown again and nothing is passed over.
    return [[r.instrumentId, read.success && at ? { state: read.data, at } : null]];
  }));
}

const FOLLOWED = `SELECT i.instrument_id FROM watchlist_items i JOIN watchlists w ON w.id = i.watchlist_id WHERE w.user_id = $1
  UNION SELECT h.instrument_id FROM holdings h JOIN investor_portfolios p ON p.id = h.portfolio_id WHERE p.user_id = $1
  UNION SELECT t.instrument_id FROM theses t WHERE t.user_id = $1 AND t.status <> 'ARCHIVED'`;

/** Keeps what the page showed. Only companies this person follows are kept, and what they no longer follow goes. One statement, so two open tabs cannot undo each other. */
export async function rememberShown(userId: string, companies: readonly { id: string; state: State }[], now = new Date()): Promise<void> {
  await db.$executeRawUnsafe(`
    WITH followed AS (${FOLLOWED}), gone AS (DELETE FROM company_looks WHERE user_id = $1 AND instrument_id NOT IN (SELECT instrument_id FROM followed))
    INSERT INTO company_looks AS l (user_id, instrument_id, state, visit_at)
    SELECT $1, s.id, s.state, $3::timestamptz FROM jsonb_to_recordset($2::jsonb) AS s(id text, state jsonb) WHERE s.id IN (SELECT instrument_id FROM followed)
    ON CONFLICT (user_id, instrument_id) DO UPDATE SET state = excluded.state,
      before = CASE WHEN l.visit_at < $3::timestamptz - make_interval(secs => $4) THEN l.state ELSE l.before END,
      before_at = CASE WHEN l.visit_at < $3::timestamptz - make_interval(secs => $4) THEN l.visit_at ELSE l.before_at END,
      visit_at = CASE WHEN l.visit_at < $3::timestamptz - make_interval(secs => $4) THEN excluded.visit_at ELSE l.visit_at END`, userId, JSON.stringify([...new Map(companies.map((c) => [c.id, c])).values()]), now, VISIT_MS / 1000);
}

/** Called when a holding, a watchlist or a thesis is deleted: what was shown about a company nobody here follows any more goes too. */
export async function forgetUnfollowed(userId: string): Promise<void> {
  await db.$executeRawUnsafe(`DELETE FROM company_looks WHERE user_id = $1 AND instrument_id NOT IN (${FOLLOWED})`, userId);
}
