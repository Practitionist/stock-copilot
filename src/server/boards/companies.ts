import 'server-only';
import type { BoardCompany } from '@/contracts';
import type { Instrument } from '@/generated/prisma/client';
import { shortName } from '@/features/company/name';
import { db } from '@/server/db';
import { toRef } from '@/server/market/instruments';
import { visibleLicences } from '@/server/policy';

type Row = Pick<Instrument, 'id' | 'exchange' | 'symbol' | 'name' | 'country' | 'currency' | 'entityType' | 'sector' | 'coverage'> & { accountsCurrency: string | null };
/** Companies with the currency of their newest accounts, in one trip. Ids we do not know are left out. */
export async function boardCompanies(ids: readonly string[]): Promise<Map<string, BoardCompany>> {
  if (ids.length === 0) return new Map();
  const rows = await db.$queryRaw<Row[]>`
    SELECT i.id, i.exchange, i.symbol, i.name, i.country, i.currency, i.entity_type::text AS "entityType", i.sector, i.coverage, s.currency AS "accountsCurrency"
    FROM instruments i LEFT JOIN LATERAL (
      SELECT currency FROM statement_periods WHERE instrument_id = i.id AND superseded_by_id IS NULL AND licence::text = ANY(${visibleLicences()}::text[])
      ORDER BY (basis = 'CONSOLIDATED') DESC, period_end DESC LIMIT 1) s ON true
    WHERE i.id = ANY(${[...new Set(ids)]}::text[])`;
  return new Map(rows.map(({ accountsCurrency, ...row }) => { const ref = toRef(row); return [row.id, { ...ref, short: shortName(ref), accountsCurrency }]; }));
}

/** Which measures have at least one yearly figure, by company. One trip. */
export async function measuresWithFigures(ids: readonly string[]): Promise<Map<string, Set<string>>> {
  if (ids.length === 0) return new Map();
  const rows = await db.$queryRaw<{ id: string; keys: string[] }[]>`
    SELECT instrument_id AS id, array_agg(DISTINCT key) AS keys FROM metric_values
    WHERE instrument_id = ANY(${[...new Set(ids)]}::text[]) AND period_type = 'ANNUAL' AND value IS NOT NULL AND inputs->>'licence' = ANY(${visibleLicences()}::text[]) GROUP BY instrument_id`;
  return new Map(rows.map((r) => [r.id, new Set(r.keys)]));
}
