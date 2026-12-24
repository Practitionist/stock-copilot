import 'server-only';
import { METRIC_BY_KEY, screenQuerySchema, type EntityKind, type InstrumentRef, type MetricSeries, type ScreenQuery, type ScreenRow } from '@/contracts';
import { Prisma } from '@/generated/prisma/client';
import { displayName } from '@/lib/company-name';
import { currencyName } from '@/lib/format';
import { db } from '@/server/db';
import { AppError } from '@/server/lib/errors';
import { toRef } from '@/server/market/instruments';
import { getHistory, latestPeriods } from '@/server/market/metrics';
import { visibleLicences } from '@/server/policy';

/** The only SQL text a filter can turn into. Values always travel as parameters. */
const OPERATORS: Record<ScreenQuery['filters'][number]['operator'], Prisma.Sql> = { GTE: Prisma.sql`>=`, LTE: Prisma.sql`<=`, GT: Prisma.sql`>`, LT: Prisma.sql`<` };
const DEFAULT_COLUMNS = ['revenue_growth_yoy', 'net_margin', 'roe'];

const isAmount = (key: string) => METRIC_BY_KEY.get(key)?.unit === 'currency';
/** Latest annual value of one metric. Amounts are ranked together, so one counts only when it is in the company's trading currency. */
const latestValue = (alias: Prisma.Sql, key: string) => Prisma.sql`${alias}.instrument_id = i.id AND ${alias}.key = ${key} AND ${alias}.period_type = 'ANNUAL' AND ${alias}.is_latest AND ${alias}.status = 'OK'
  AND ${alias}.inputs->>'licence' = ANY(${visibleLicences()}) ${METRIC_BY_KEY.get(key)?.unit === 'currency' ? Prisma.sql`AND ${alias}.inputs->>'currency' = i.currency` : Prisma.empty}`;

/** Everything a screen turns into: which companies, and in what order. Refuses what cannot be compared. */
function prepare(input: ScreenQuery) {
  // Validated again here: the copilot and saved screens reach this without passing the API route.
  const parsed = screenQuerySchema.safeParse(input);
  if (!parsed.success) throw new AppError('INVALID_INPUT', 'One of the filters is not valid.', parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
  const query = parsed.data;
  const used = [...query.filters.map((f) => f.metricKey), ...(query.sort ? [query.sort.metricKey] : [])];
  // Zero is the same in every currency, so "free cash flow above zero" works for both markets together.
  const amounts = [...query.filters.filter((f) => f.value !== 0).map((f) => f.metricKey), ...(query.sort ? [query.sort.metricKey] : [])];
  if (query.country === 'ALL' && amounts.some((k) => METRIC_BY_KEY.get(k)?.unit === 'currency'))
    throw new AppError('INVALID_INPUT', 'Rupee and dollar amounts cannot be compared directly. Choose India or the US to filter or sort by an amount.');

  const scope = [
    Prisma.sql`i.coverage`,
    ...(query.country === 'ALL' ? [] : [Prisma.sql`i.country = ${query.country}`]),
    ...(query.sectors.length > 0 ? [Prisma.sql`i.sector = ANY(${query.sectors})`] : []),
  ];
  const conditions = [
    ...scope,
    ...query.filters.map((f) => Prisma.sql`EXISTS (SELECT 1 FROM metric_values m WHERE ${latestValue(Prisma.sql`m`, f.metricKey)} AND m.value ${OPERATORS[f.operator]} ${f.value}::float8)`),
  ];
  const where = Prisma.join(conditions, ' AND ');
  const sortJoin = query.sort ? Prisma.sql`LEFT JOIN metric_values s ON ${latestValue(Prisma.sql`s`, query.sort.metricKey)}` : Prisma.empty;
  const order = query.sort ? (query.sort.direction === 'asc' ? Prisma.sql`s.value ASC NULLS LAST, i.id` : Prisma.sql`s.value DESC NULLS LAST, i.id`) : Prisma.sql`i.phase, i.name, i.id`;

  return { query, used, scope, where, sortJoin, order };
}

export async function runScreen(input: ScreenQuery): Promise<{ rows: ScreenRow[]; total: number; page: number; missingData: number }> {
  const { query, used, scope, where, sortJoin, order } = prepare(input);
  const hasAll = [...new Set(used)].map((key) => Prisma.sql`EXISTS (SELECT 1 FROM metric_values m WHERE ${latestValue(Prisma.sql`m`, key)})`);
  const [ids, [{ total }], [{ missingData }]] = await Promise.all([
    db.$queryRaw<{ id: string }[]>`SELECT i.id FROM instruments i ${sortJoin} WHERE ${where} ORDER BY ${order} LIMIT ${query.pageSize} OFFSET ${(query.page - 1) * query.pageSize}`,
    db.$queryRaw<{ total: number }[]>`SELECT count(*)::int AS total FROM instruments i WHERE ${where}`,
    hasAll.length === 0 ? [{ missingData: 0 }] : db.$queryRaw<{ missingData: number }[]>`SELECT count(*)::int AS "missingData" FROM instruments i WHERE ${Prisma.join(scope, ' AND ')} AND NOT (${Prisma.join(hasAll, ' AND ')})`,
  ]);
  if (ids.length === 0) return { rows: [], total, page: query.page, missingData };

  const columns = [...new Set(used.length > 0 ? used : DEFAULT_COLUMNS)];
  const pageIds = ids.map((r) => r.id);
  const [instruments, values] = await Promise.all([
    db.instrument.findMany({ where: { id: { in: pageIds } } }),
    db.$queryRaw<{ id: string; key: string; value: number }[]>`
      SELECT i.id, m.key, m.value FROM instruments i JOIN metric_values m ON (${Prisma.join(columns.map((key) => Prisma.sql`(${latestValue(Prisma.sql`m`, key)})`), ' OR ')}) WHERE i.id = ANY(${pageIds})`,
  ]);
  const byId = new Map(instruments.map((i) => [i.id, i]));
  const rows = pageIds.flatMap((id): ScreenRow[] => {
    const instrument = byId.get(id);
    return instrument ? [{ instrument: toRef(instrument), values: Object.fromEntries(columns.map((k) => [k, values.find((v) => v.id === id && v.key === k)?.value ?? null])) }] : [];
  });
  return { rows: await withReasons(rows, columns.filter(isAmount)), total, page: query.page, missingData };
}

/** An amount left out because it is in another currency is a gap we can explain. */
async function withReasons(rows: ScreenRow[], amountKeys: string[]): Promise<ScreenRow[]> {
  const gaps = rows.filter((r) => amountKeys.some((k) => r.values[k] === null)).map((r) => r.instrument.id);
  if (gaps.length === 0) return rows;
  const other = await db.$queryRaw<{ id: string; key: string; currency: string }[]>`
    SELECT i.id, m.key, m.inputs->>'currency' AS currency FROM instruments i JOIN metric_values m ON m.instrument_id = i.id
    WHERE i.id = ANY(${gaps}) AND m.key = ANY(${amountKeys}) AND m.period_type = 'ANNUAL' AND m.is_latest AND m.status = 'OK' AND m.inputs->>'licence' = ANY(${visibleLicences()}) AND m.inputs->>'currency' <> i.currency`;
  return rows.map((row) => {
    const mine = other.filter((o) => o.id === row.instrument.id);
    return mine.length === 0 ? row : { ...row, reasons: Object.fromEntries(mine.map((o) => [o.key, `Reported in ${currencyName(o.currency)}, so it is not ranked against amounts in ${currencyName(row.instrument.currency)}. The company page shows it.`])) };
  });
}

/** Sectors that have at least one covered company, for the filter list. */
export async function listSectors(country?: 'IN' | 'US'): Promise<{ sector: string; count: number }[]> {
  const rows = await db.instrument.groupBy({ by: ['sector'], where: { coverage: true, sector: { not: null }, ...(country ? { country } : {}) }, _count: true, orderBy: { sector: 'asc' } });
  return rows.map((r) => ({ sector: r.sector ?? '', count: r._count }));
}

/**
 * The rule of `latestValue` for many companies and measures at once: one row per company. It is one pass over the
 * index on (key, is_latest). Asking per company would read that index again for each of them.
 */
const latestValues = (keys: readonly string[]) => Prisma.sql`SELECT m.instrument_id, json_object_agg(m.key, m.value) AS values FROM metric_values m JOIN instruments i ON i.id = m.instrument_id
  WHERE i.coverage AND m.key = ANY(${[...keys]}) AND m.period_type = 'ANNUAL' AND m.is_latest AND m.status = 'OK' AND m.inputs->>'licence' = ANY(${visibleLicences()})
    AND (m.key <> ALL(${keys.filter(isAmount)}) OR m.inputs->>'currency' = i.currency) GROUP BY m.instrument_id`;

export interface PageCompany { instrument: InstrumentRef; metrics: MetricSeries[] }
/** One page of matches with every yearly figure of the measures shown. Two trips one after the other, as `runScreen` makes. */
export async function screenPage(input: ScreenQuery, columns: readonly string[]): Promise<{ companies: PageCompany[]; total: number }> {
  const { query, where, sortJoin, order } = prepare(input);
  const [ids, [{ total }]] = await Promise.all([
    db.$queryRaw<{ id: string }[]>`SELECT i.id FROM instruments i ${sortJoin} WHERE ${where} ORDER BY ${order} LIMIT ${query.pageSize} OFFSET ${(query.page - 1) * query.pageSize}`,
    db.$queryRaw<{ total: number }[]>`SELECT count(*)::int AS total FROM instruments i WHERE ${where}`,
  ]);
  const found = new Map((await getHistory(ids.map((r) => r.id), columns)).map((h) => [h.instrument.id, h]));
  return { total, companies: ids.flatMap(({ id }) => {
    const h = found.get(id);
    return h ? [{ instrument: toRef(h.instrument), metrics: columns.flatMap((key): MetricSeries[] => {
      const definition = METRIC_BY_KEY.get(key);
      const history = h.points.filter((p) => p.key === key && p.periodType === 'ANNUAL');
      // The same choice of period as `is_latest`, which the filters use.
      const end = latestPeriods(history).get(`${key}|ANNUAL`);
      return definition ? [{ definition, history, latest: history.find((p) => p.periodEnd === end) ?? null }] : [];
    }) }] : [];
  }) };
}

export interface MatchRow { id: string; name: string; exchange: string; symbol: string; country: 'IN' | 'US'; currency: 'INR' | 'USD'; entityType: EntityKind; sector: string | null; values: Record<string, number | null> }
/** More than this cannot be read as one picture. The total still says how many there are. */
export const MAX_MATCHES = 500;
/** Every match with its latest yearly figures, by sector and then name, in one trip. */
export async function screenMatches(input: ScreenQuery, keys: readonly string[]): Promise<{ rows: MatchRow[]; total: number }> {
  const { where } = prepare(input);
  const rows = await db.$queryRaw<(Omit<MatchRow, 'values'> & { values: Record<string, number> | null; total: number })[]>`
    SELECT p.*, v.values
    FROM (SELECT i.id, i.name, i.exchange, i.symbol, i.country, i.currency, i.entity_type::text AS "entityType", i.sector, count(*) OVER ()::int AS total
      FROM instruments i WHERE ${where} ORDER BY i.sector NULLS LAST, i.name, i.id LIMIT ${MAX_MATCHES}) p
    LEFT JOIN (${latestValues(keys)}) v ON v.instrument_id = p.id
    ORDER BY p.sector NULLS LAST, p.name, p.id`;
  return { total: rows[0]?.total ?? 0, rows: rows.map(({ id, name, exchange, symbol, country, currency, entityType, sector, values }) => ({ id, name: displayName(name), exchange, symbol, country, currency, entityType, sector, values: Object.fromEntries(keys.map((k) => [k, values?.[k] ?? null])) })) };
}

/** Latest yearly figures of every covered company for a few measures, so the page can count matches while someone types. */
export async function conditionFigures(keys: readonly string[]): Promise<{ companies: { id: string; country: 'IN' | 'US'; sector: string | null }[]; values: Record<string, Record<string, number>> }> {
  const known = [...new Set(keys)].filter((k) => METRIC_BY_KEY.has(k));
  if (known.length === 0) return { companies: [], values: {} };
  const rows = await db.$queryRaw<{ id: string; country: 'IN' | 'US'; sector: string | null; values: Record<string, number> | null }[]>`
    SELECT i.id, i.country, i.sector, v.values FROM instruments i LEFT JOIN (${latestValues(known)}) v ON v.instrument_id = i.id WHERE i.coverage ORDER BY i.id`;
  return {
    companies: rows.map(({ id, country, sector }) => ({ id, country, sector })),
    values: Object.fromEntries(known.map((k) => [k, Object.fromEntries(rows.flatMap((r) => (r.values?.[k] == null ? [] : [[r.id, r.values[k]]])))])),
  };
}
