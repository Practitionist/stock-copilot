import 'server-only';
import type { BoardCompany } from '@/contracts';
import type { Instrument } from '@/generated/prisma/client';
import { shortName } from '@/features/company/name';
import { db } from '@/server/db';
import { toRef } from '@/server/market/instruments';
import { visibleLicences } from '@/server/policy';
import { ownFigures, withOwn } from '@/server/reports/private-figures';

type Row = Pick<Instrument, 'id' | 'exchange' | 'symbol' | 'name' | 'country' | 'currency' | 'entityType' | 'sector' | 'coverage'> & { accountsCurrency: string | null };
/**
 * Companies with the currency of their newest accounts. Ids we do not know are left out. For the viewer, a company they
 * have a confirmed report of counts as one with accounts. Null is a stranger, who never sees that.
 */
export async function boardCompanies(ids: readonly string[], viewerId: string | null): Promise<Map<string, BoardCompany>> {
  if (ids.length === 0) return new Map();
  const [rows, own] = await Promise.all([db.$queryRaw<Row[]>`
    SELECT i.id, i.exchange, i.symbol, i.name, i.country, i.currency, i.entity_type::text AS "entityType", i.sector, i.coverage, s.currency AS "accountsCurrency"
    FROM instruments i LEFT JOIN LATERAL (
      SELECT currency FROM statement_periods WHERE instrument_id = i.id AND superseded_by_id IS NULL AND licence::text = ANY(${visibleLicences()}::text[])
      ORDER BY (basis = 'CONSOLIDATED') DESC, period_end DESC LIMIT 1) s ON true
    WHERE i.id = ANY(${[...new Set(ids)]}::text[])`, ownFigures(viewerId, ids)]);
  return new Map(rows.map(({ accountsCurrency, ...row }) => { const ref = withOwn(toRef(row), own); return [row.id, { ...ref, short: shortName(ref), accountsCurrency: own.get(row.id)?.currency ?? accountsCurrency }]; }));
}

/** Which measures have at least one yearly figure, by company. One trip. */
export async function measuresWithFigures(ids: readonly string[], viewerId: string | null): Promise<Map<string, Set<string>>> {
  if (ids.length === 0) return new Map();
  const [rows, own] = await Promise.all([db.$queryRaw<{ id: string; keys: string[] }[]>`
    SELECT instrument_id AS id, array_agg(DISTINCT key) AS keys FROM metric_values
    WHERE instrument_id = ANY(${[...new Set(ids)]}::text[]) AND period_type = 'ANNUAL' AND value IS NOT NULL AND inputs->>'licence' = ANY(${visibleLicences()}::text[]) GROUP BY instrument_id`, ownFigures(viewerId, ids)]);
  return new Map([...rows.map((r) => [r.id, new Set(r.keys)] as const), ...[...own].map(([id, o]) => [id, new Set(o.points.flatMap((p) => (p.value === null ? [] : [p.key])))] as const)]);
}
