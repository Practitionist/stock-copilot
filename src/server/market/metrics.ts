import 'server-only';
import { z } from 'zod';
import type { DataLicence, MetricValue, Prisma, StatementBasis, StatementPeriod } from '@/generated/prisma/client';
import { LINE_ITEMS, METRIC_BY_KEY, type ComputedMetric, type EntityKind, type FinanceInput, type FinancePeriod, type LineItem, type MetricPoint, type RedFlag } from '@/contracts';
import { db } from '@/server/db';
import { checkPeriodSequence, detectRestatements, financeEngine } from '@/server/finance/index';
import { visibleLicences } from '@/server/policy';
import { definitionBreakFor, readDefinition, type SeriesBreak } from './definition-breaks';
import { reportPage } from './providers/annual-reports/figures';
import { STATED, statedFigures } from './providers/bank-reports/figures';
import { isIndianFilerSource, PER_SHARE_REASON } from './providers/sec/india';
import { itemName, missingName } from './providers/types';
import { isoDay, lockInstrument, parseItems, toDate } from './statements';

/** Stored in MetricValue.inputs. Licence travels with the number so it can be filtered on read. */
const lineageSchema = z.object({
  statementIds: z.array(z.string()).default([]), items: z.array(z.string()).default([]),
  licence: z.enum(['PUBLIC', 'COMMERCIAL', 'UNLICENSED', 'USER', 'TEST']), source: z.string(), sourceUrl: z.string().nullable(), asOf: z.string(), currency: z.string().nullable().default(null),
  /** Set when the metric would compare figures reported under two definitions. */
  definitionBreak: z.object({ items: z.array(z.string()), since: z.string() }).optional(),
  /** Set when the figure is the company's own and not worked out by us. */
  stated: z.object({ label: z.string(), basis: z.string(), measuredBy: z.string().nullable(), also: z.number().nullable(), alsoPage: z.number().optional(), alsoFrom: z.object({ source: z.string(), sourceUrl: z.string() }).optional(), unlike: z.string().optional() }).optional(),
});
export type Lineage = z.infer<typeof lineageSchema>;

const STRICTNESS: DataLicence[] = ['PUBLIC', 'COMMERCIAL', 'USER', 'UNLICENSED', 'TEST'];
const strictest = (list: DataLicence[]): DataLicence => list.reduce((a, b) => (STRICTNESS.indexOf(b) > STRICTNESS.indexOf(a) ? b : a), 'PUBLIC');

/** Group accounts are the better picture of a company; standalone is used only when nothing else exists. */
export const basisOf = (found: readonly { basis: StatementBasis }[]): StatementBasis | null => (found.some((f) => f.basis === 'CONSOLIDATED') ? 'CONSOLIDATED' : (found[0]?.basis ?? null));
export async function statementBasis(instrumentId: string): Promise<StatementBasis | null> {
  const found = await db.statementPeriod.groupBy({ by: ['basis'], where: { instrumentId, supersededById: null, licence: { in: visibleLicences() } } });
  return basisOf(found);
}

const toPeriod = (s: StatementPeriod): FinancePeriod => ({ id: s.id, basis: s.basis, periodType: s.periodType, periodEnd: isoDay(s.periodEnd), currency: s.currency, items: parseItems(s.items) });

/** Adds problems that only show when a statement is compared with the one before it (unit jumps, currency changes). */
function integrityUpdates(statements: StatementPeriod[]): { id: string; integrity: { rule: string; detail: string }[] }[] {
  return (['CONSOLIDATED', 'STANDALONE'] as const).flatMap((basis) => (['ANNUAL', 'QUARTER'] as const).flatMap((type) => {
    const series = statements.filter((s) => s.basis === basis && s.periodType === type);
    const issues = checkPeriodSequence(series.map(toPeriod));
    return series.flatMap((s) => {
      const integrity = [...financeEngine.checkIntegrity(parseItems(s.items)), ...issues.filter((i) => i.periodEnd.slice(0, 10) === isoDay(s.periodEnd)).map(({ rule, detail }) => ({ rule, detail }))];
      return JSON.stringify(integrity) === JSON.stringify(s.integrity) ? [] : [{ id: s.id, integrity }];
    });
  }));
}

const seriesBreaks = (statements: StatementPeriod[]): SeriesBreak[] => statements.flatMap((s) => readDefinition(s.items).breaks.map((item) => ({ item, periodType: s.periodType, from: isoDay(s.periodEnd), label: s.fiscalLabel })));

/** The engine cannot see a split between the accounts and the price, and one would make every valuation figure wrong. */
async function usablePrice(instrument: { id: string; currency: string }, newest: StatementPeriod | undefined) {
  if (!newest || newest.currency !== instrument.currency) return null;
  const licence = { in: visibleLicences() };
  const bar = await db.priceBar.findFirst({ where: { instrumentId: instrument.id, licence }, orderBy: { date: 'desc' } });
  if (!bar) return null;
  const [from, to] = newest.periodEnd < bar.date ? [newest.periodEnd, bar.date] : [bar.date, newest.periodEnd];
  const split = await db.corporateEvent.findFirst({ where: { instrumentId: instrument.id, type: { in: ['SPLIT', 'BONUS'] }, date: { gte: from, lte: to }, licence } });
  return split ? null : bar;
}

/** Recomputes every metric from the current statements and replaces the stored set in one transaction. */
export async function recomputeMetrics(instrumentId: string): Promise<{ stored: number; available: number }> {
  const instrument = await db.instrument.findUniqueOrThrow({ where: { id: instrumentId } });
  const licences = visibleLicences();
  const [statements, shareholding] = await Promise.all([
    db.statementPeriod.findMany({ where: { instrumentId, supersededById: null, licence: { in: licences } }, orderBy: { periodEnd: 'asc' } }),
    db.shareholdingPeriod.findMany({ where: { instrumentId, licence: { in: licences } }, orderBy: { periodEnd: 'asc' } }),
  ]);
  const accountsCurrency = statements.at(-1)?.currency ?? null;
  const bar = await usablePrice(instrument, statements.at(-1));
  const input: FinanceInput = {
    entityType: instrument.entityType,
    annual: statements.filter((s) => s.periodType === 'ANNUAL').map(toPeriod), quarterly: statements.filter((s) => s.periodType === 'QUARTER').map(toPeriod),
    price: bar ? { close: bar.close.toNumber(), date: isoDay(bar.date) } : null,
    shareholding: shareholding.map((s) => ({ periodEnd: isoDay(s.periodEnd), promoterPct: s.promoterPct, promoterPledgedPct: s.promoterPledgedPct })),
  };
  const breaks = seriesBreaks(statements);
  const ends = new Map(statements.map((s) => [s.id, isoDay(s.periodEnd)]));
  const broken = new Map<ComputedMetric, NonNullable<Lineage['definitionBreak']>>();
  const computed = financeEngine.computeMetrics(input).map((m): ComputedMetric => {
    const found = m.status === 'OK' ? definitionBreakFor(m, breaks, ends) : null;
    if (!found) return m;
    const masked: ComputedMetric = { ...m, value: null, status: 'INSUFFICIENT_DATA', missing: found.items.map((i) => `${itemName(i)} under one definition`) };
    broken.set(masked, { items: found.items.map(itemName), since: found.since });
    return masked;
  });
  const byId = new Map(statements.map((s) => [s.id, s]));

  const lineage = (m: ComputedMetric): Lineage => {
    const used = m.inputs.statementIds.flatMap((id) => byId.get(id) ?? []);
    const group = METRIC_BY_KEY.get(m.key)?.group;
    const holding = group === 'ownership' ? shareholding.find((s) => isoDay(s.periodEnd) === m.periodEnd) : undefined;
    const own = used.find((s) => isoDay(s.periodEnd) === m.periodEnd) ?? used.at(-1);
    const main = holding ?? own ?? statements.at(-1);
    const priced = group === 'valuation' ? bar : null;
    const place = (main && !holding && reportPage(instrumentId, main.sourceUrl, m.inputs.items)) || { source: main?.source ?? 'unknown', sourceUrl: main?.sourceUrl ?? null };
    return {
      statementIds: m.inputs.statementIds, items: m.inputs.items, currency: own?.currency ?? accountsCurrency,
      licence: strictest([...(used.length > 0 ? used : statements).map((s) => s.licence), ...(holding ? [holding.licence] : []), ...(priced ? [priced.licence] : [])]),
      source: [place.source, ...(priced ? [priced.source] : [])].join(' + '), sourceUrl: place.sourceUrl, asOf: priced ? isoDay(priced.date) : m.periodEnd,
      ...(broken.has(m) ? { definitionBreak: broken.get(m) } : {}),
    };
  };
  const latest = latestPeriods(computed);
  const rows = new Map<string, Prisma.MetricValueCreateManyInput>();
  for (const m of computed) {
    if (!METRIC_BY_KEY.has(m.key)) continue;
    const value = m.status === 'OK' && typeof m.value === 'number' && Number.isFinite(m.value) ? m.value : null;
    rows.set(`${m.key}|${m.periodType}|${m.periodEnd}`, {
      instrumentId, key: m.key, periodType: m.periodType, periodEnd: toDate(m.periodEnd), value, status: value === null && m.status === 'OK' ? 'INSUFFICIENT_DATA' : m.status,
      missing: m.missing, formulaVersion: m.formulaVersion, inputs: lineage(m), isLatest: latest.get(`${m.key}|${m.periodType}`) === m.periodEnd,
    });
  }
  // What a bank prints under Indian rules takes the place of the whole series we would work out from its accounts, so that
  // no line changes its rulebook half way and Indian banks can be set beside each other.
  const stated = statedFigures(instrumentId), own = new Set(stated.map((s) => s.key));
  for (const [k, r] of rows) if (own.has(r.key)) rows.delete(k);
  const newest = latestPeriods(stated.map((s) => ({ key: s.key, periodType: 'ANNUAL', periodEnd: s.periodEnd, status: 'OK' })));
  for (const s of stated) {
    const inputs: Lineage = { statementIds: [], items: [], licence: 'PUBLIC', source: s.source, sourceUrl: s.sourceUrl, asOf: s.periodEnd, currency: null, stated: { label: s.label, basis: s.basis, measuredBy: s.measuredBy, also: s.also, ...(s.alsoPage ? { alsoPage: s.alsoPage } : {}), ...(s.alsoFrom ? { alsoFrom: s.alsoFrom } : {}), ...(s.unlike ? { unlike: s.unlike } : {}) } };
    rows.set(`${s.key}|ANNUAL|${s.periodEnd}`, { instrumentId, key: s.key, periodType: 'ANNUAL', periodEnd: toDate(s.periodEnd), value: s.value, status: 'OK', missing: [], formulaVersion: STATED, inputs, isLatest: newest.get(`${s.key}|ANNUAL`) === s.periodEnd });
  }
  const data = [...rows.values()];
  await db.$transaction(async (tx) => {
    await lockInstrument(tx, instrumentId);
    await tx.metricValue.deleteMany({ where: { instrumentId } });
    await tx.metricValue.createMany({ data });
    for (const { id, integrity } of integrityUpdates(statements)) await tx.statementPeriod.update({ where: { id }, data: { integrity } });
    await tx.instrument.update({ where: { id: instrumentId }, data: { coverage: statements.length + stated.length > 0 } });
  }, { timeout: 60_000, maxWait: 20_000 });
  return { stored: data.length, available: data.filter((d) => d.value !== null).length };
}

const CURRENT_MS = 380 * 86_400_000; // the same "still current" window the red-flag rules use
/**
 * Which period counts as "latest" for each metric: the newest one with a value, so a quarter filed without a
 * balance sheet does not hide a good figure. A value more than a year behind the newest period is not
 * current any more (the company stopped reporting it), so then the newest, empty period is the latest.
 */
export function latestPeriods(computed: Pick<ComputedMetric, 'key' | 'periodType' | 'periodEnd' | 'status'>[]): Map<string, string> {
  const newest = new Map<string, string>(), newestOk = new Map<string, string>();
  for (const m of computed) {
    const k = `${m.key}|${m.periodType}`;
    if (m.periodEnd > (newest.get(k) ?? '')) newest.set(k, m.periodEnd);
    if (m.status === 'OK' && m.periodEnd > (newestOk.get(k) ?? '')) newestOk.set(k, m.periodEnd);
  }
  return new Map([...newest].map(([k, end]) => { const ok = newestOk.get(k); return [k, ok && Date.parse(end) - Date.parse(ok) <= CURRENT_MS ? ok : end]; }));
}

const KIND_NAME: Record<EntityKind, string> = { GENERAL: 'this kind of company', BANK: 'banks', NBFC: 'lenders', INSURER: 'insurers' };
const missingList = (json: Prisma.JsonValue): string[] => (Array.isArray(json) ? json.filter((x): x is string => typeof x === 'string') : []);

/** Without the columns nobody shows. */
export type StoredMetric = Omit<MetricValue, 'id' | 'instrumentId' | 'computedAt'>;
function toPoint(row: StoredMetric, instrument: { entityType: EntityKind; country: string }): MetricPoint | null {
  const lineage = lineageSchema.safeParse(row.inputs);
  return lineage.success && visibleLicences().includes(lineage.data.licence) ? pointOf(row, instrument, lineage.data) : null;
}
type Computed = Pick<MetricValue, 'key' | 'periodType' | 'periodEnd' | 'value' | 'status' | 'missing' | 'formulaVersion'>;
/** A computed value as people see it, with the reason when there is none. The caller has checked that it may be shown. */
export function pointOf(row: Computed, { entityType, country }: { entityType: EntityKind; country: string }, { source, sourceUrl, asOf, licence, currency, definitionBreak: changed, stated }: Omit<Lineage, 'statementIds' | 'items'>): MetricPoint {
  const missing = missingList(row.missing);
  const isAmount = METRIC_BY_KEY.get(row.key)?.unit === 'currency';
  // An amount we cannot label correctly is worse than none.
  const unlabelled = row.value !== null && isAmount && currency !== 'INR' && currency !== 'USD';
  const reason = unlabelled ? 'The accounts are in a currency we cannot show yet. Ratios and growth rates are not affected.'
    : row.status === 'OK' ? null
    : country === 'US' && METRIC_BY_KEY.get(row.key)?.group === 'ownership' ? 'US companies do not report a promoter holding.'
    : changed ? `The company reports ${changed.items.join(' and ')} under a different definition before ${changed.since}, so the periods cannot be compared.`
    : row.status === 'NOT_APPLICABLE' ? `Not a meaningful measure for ${KIND_NAME[entityType]}.`
    : isIndianFilerSource(source) && missing.some((m) => /sharesOutstanding|eps/.test(m)) ? PER_SHARE_REASON
    : missing.length > 0 ? `Not enough data. Missing: ${missing.map(missingName).join(', ')}.` : 'Not enough data in the filings we hold.';
  return { key: row.key, periodType: row.periodType, periodEnd: isoDay(row.periodEnd), value: unlabelled ? null : row.value, currency: isAmount ? currency : null, status: unlabelled ? 'INSUFFICIENT_DATA' : row.status, reason, formulaVersion: row.formulaVersion, provenance: { source, sourceUrl, asOf, licence }, ...(stated ? { stated } : {}) };
}

/** Newest first. `limit` is the number of periods per metric and period type. */
export async function getMetrics(id: string, keys?: string[], opts: { periodType?: 'ANNUAL' | 'QUARTER'; limit?: number } = {}): Promise<MetricPoint[]> {
  const [instrument, rows] = await Promise.all([
    db.instrument.findUnique({ where: { id }, select: { entityType: true, country: true } }),
    db.metricValue.findMany({ where: { instrumentId: id, ...(keys ? { key: { in: keys } } : {}), ...(opts.periodType ? { periodType: opts.periodType } : {}) }, orderBy: [{ periodEnd: 'desc' }, { key: 'asc' }] }),
  ]);
  return instrument ? pointsOf(instrument, rows, opts.limit) : [];
}
/** Periods of each measure and kind of period, unless more are asked for. */
export const PERIODS = 12;
/** Stored metrics, newest first, as screens see them. */
export const pointsOf = (instrument: { entityType: EntityKind; country: string }, rows: readonly StoredMetric[], limit?: number): MetricPoint[] => newest(rows.flatMap((row) => toPoint(row, instrument) ?? []), limit);
/** The first `limit` periods of each measure and kind of period. The points come newest first. */
export function newest(points: readonly MetricPoint[], limit = PERIODS): MetricPoint[] {
  const seen = new Map<string, number>();
  return points.filter(({ key, periodType }) => { const k = `${key}|${periodType}`, n = seen.get(k) ?? 0; seen.set(k, n + 1); return n < limit; });
}

/** The latest yearly value of a few measures for many companies at once, in one query. */
export async function getLatestAnnual(instruments: readonly { id: string; entityType: EntityKind; country: string }[], keys: string[]): Promise<Map<string, MetricPoint[]>> {
  const rows = instruments.length === 0 ? [] : await db.metricValue.findMany({ where: { instrumentId: { in: instruments.map((i) => i.id) }, key: { in: keys }, periodType: 'ANNUAL', isLatest: true } });
  return new Map(instruments.map((i) => [i.id, rows.filter((r) => r.instrumentId === i.id).flatMap((r) => toPoint(r, i) ?? [])]));
}

/** Every period of a few measures for many companies at once, newest first, or only the `latest` few of each. Two queries side by side. */
export async function getHistory(ids: readonly string[], keys: readonly string[], periodTypes: readonly ('ANNUAL' | 'QUARTER')[] = ['ANNUAL', 'QUARTER'], latest = 1000) {
  if (ids.length === 0) return [];
  const [instruments, rows] = await Promise.all([
    db.instrument.findMany({ where: { id: { in: [...ids] } } }),
    // Counted back from each company's own newest period, so one whose accounts are old keeps its history.
    db.$queryRaw<(StoredMetric & { instrumentId: string })[]>`
      SELECT instrument_id AS "instrumentId", key, period_type::text AS "periodType", period_end AS "periodEnd", value, status::text AS status, missing, formula_version AS "formulaVersion", inputs, is_latest AS "isLatest"
      FROM (SELECT *, row_number() OVER (PARTITION BY instrument_id, key, period_type ORDER BY period_end DESC) AS place FROM metric_values
        WHERE instrument_id = ANY(${[...ids]}::text[]) AND key = ANY(${[...keys]}::text[]) AND period_type::text = ANY(${[...periodTypes]}::text[])) m
      WHERE place <= ${latest} ORDER BY period_end DESC`,
  ]);
  return instruments.map((instrument) => ({ instrument, points: rows.filter((r) => r.instrumentId === instrument.id).flatMap((r) => toPoint(r, instrument) ?? []) }));
}

export async function getRedFlags(id: string): Promise<RedFlag[]> {
  const [instrument, rows, statements] = await Promise.all([
    db.instrument.findUnique({ where: { id }, select: { entityType: true } }),
    db.metricValue.findMany({ where: { instrumentId: id }, orderBy: { periodEnd: 'asc' } }),
    // Every version, oldest first.
    db.statementPeriod.findMany({ where: { instrumentId: id, licence: { in: visibleLicences() } }, orderBy: [{ periodEnd: 'desc' }, { version: 'asc' }] }),
  ]);
  return instrument ? flagsOf(instrument.entityType, rows, statements) : [];
}
/** Metrics oldest first; statements in every version, newest period first and oldest version first. */
export function flagsOf(entityType: EntityKind, rows: readonly StoredMetric[], statements: StatementPeriod[]): RedFlag[] {
  const breaks = seriesBreaks(statements.filter((s) => s.supersededById === null));
  const visible = rows.flatMap((row): ComputedMetric[] => {
    const lineage = lineageSchema.safeParse(row.inputs);
    if (!lineage.success || !visibleLicences().includes(lineage.data.licence)) return [];
    const { statementIds, items } = lineage.data;
    // Rules compare a metric with its own past, so readings from before a change of definition are left out.
    if (breaks.some((b) => b.periodType === row.periodType && items.includes(b.item) && isoDay(row.periodEnd) < b.from)) return [];
    return [{ key: row.key, periodType: row.periodType, periodEnd: isoDay(row.periodEnd), value: row.value, status: row.status, missing: missingList(row.missing), formulaVersion: row.formulaVersion, inputs: { statementIds, items } }];
  });
  const flags = visible.length > 0 ? financeEngine.detectRedFlags(visible, entityType) : [];
  return [...flags, ...restatements(statements)];
}

const RESTATEMENT_WINDOW_MS = 3 * 366 * 86_400_000;
/** Changes to accounts older than three years are history, not a warning. */
function restatements(rows: StatementPeriod[]): RedFlag[] {
  const newest = rows[0]?.periodEnd.getTime() ?? 0;
  const versionOf = new Map(rows.map((r) => [r.id, r.version]));
  // A row we stopped reading that way (withdrawn, or replaced by an earlier version) is not a correction by the company.
  const isOurs = (r: StatementPeriod) => r.supersededById !== null && (versionOf.get(r.supersededById) ?? 0) < r.version;
  const recent = rows.filter((r) => newest - r.periodEnd.getTime() <= RESTATEMENT_WINDOW_MS && !isOurs(r));
  return detectRestatements(recent.map((row) => {
    // A figure moved to another definition was not corrected, so the versions before that say nothing about it.
    const later = recent.filter((r) => r.basis === row.basis && r.periodType === row.periodType && r.periodEnd.getTime() === row.periodEnd.getTime() && r.version > row.version);
    const redefined = new Set<LineItem>(later.flatMap((r) => readDefinition(r.items).redefined));
    const period = toPeriod(row);
    return { ...period, items: Object.fromEntries(LINE_ITEMS.filter((k) => !redefined.has(k) && period.items[k] !== undefined).map((k) => [k, period.items[k]])) };
  }));
}
