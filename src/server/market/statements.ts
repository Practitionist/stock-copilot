import 'server-only';
import { randomUUID } from 'node:crypto';
import type { DataLicence, Prisma, StatementPeriod } from '@/generated/prisma/client';
import { LINE_ITEMS, type StatementItems } from '@/contracts';
import { db, type Tx } from '@/server/db';
import { financeEngine } from '@/server/finance/index';
import type { ProviderFiling, ProviderStatement } from './providers/types';

export const toDate = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00Z`);
export const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/** Reads stored JSON defensively: only known line items with finite numbers survive. */
export function parseItems(json: Prisma.JsonValue): StatementItems {
  const raw = json && typeof json === 'object' && !Array.isArray(json) ? json : {};
  const items: StatementItems = {};
  for (const key of LINE_ITEMS) { const v = raw[key]; if (typeof v === 'number' && Number.isFinite(v)) items[key] = v; }
  return items;
}
const sameItems = (a: StatementItems, b: StatementItems) => LINE_ITEMS.every((k) => (a[k] ?? null) === (b[k] ?? null));

/** Serialises ingestion per company across server instances. */
export const lockInstrument = (tx: Tx, instrumentId: string) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`ingest:${instrumentId}`}, 0))`;

export async function saveFilings(instrumentId: string, source: string, licence: DataLicence, filings: ProviderFiling[]): Promise<string[]> {
  const unique = [...new Map(filings.map((f) => [f.externalId, f])).values()];
  const known = new Map((await db.filing.findMany({ where: { source, externalId: { in: unique.map((f) => f.externalId) } }, select: { externalId: true, sourceUrl: true } })).map((f) => [f.externalId, f.sourceUrl]));
  const data = unique.map((f) => ({ instrumentId, type: f.type, form: f.form, title: f.title, periodEnd: f.periodEnd ? toDate(f.periodEnd) : null, filedAt: f.filedAt ? toDate(f.filedAt) : null, sourceUrl: f.sourceUrl, externalId: f.externalId, source, licence }));
  const fresh = data.filter((d) => !known.has(d.externalId));
  await db.filing.createMany({ data: fresh, skipDuplicates: true });
  // A row first created from a statement only links to the index page; add the document once it is known.
  for (const d of data) if (known.has(d.externalId) && known.get(d.externalId) !== d.sourceUrl && !isIndexPage(d.sourceUrl)) await db.filing.updateMany({ where: { source, externalId: d.externalId }, data: { sourceUrl: d.sourceUrl, title: d.title, periodEnd: d.periodEnd } });
  return fresh.map((f) => f.externalId);
}
export const isIndexPage = (url: string) => /-index\.html?$/.test(url);

const versionKey = (s: { sourceUrl: string | null; source: string; filedAt: string | null }) => s.sourceUrl ?? `${s.source}|${s.filedAt ?? ''}`;
/** "sec-edgar:companyfacts (derived, ...)" and "sec-edgar:companyfacts" are one source, and so are the annual reports of a company, whatever the year and page. */
const sourceFamily = (source: string) => source.split(' (')[0].replace(/^Annual report \d{4}-\d{2},/, 'Annual report,').replace(/, page \d+$/, '');
/** Stored in `supersededById` when a period is no longer produced at all, so there is no newer row to point to. */
export const WITHDRAWN = 'withdrawn';
/** Sources give every period they have, so a gap inside their range means "not reported any more"; outside it means nothing. */
const isCovered = (incoming: ProviderStatement[], row: StatementPeriod) => {
  const end = isoDay(row.periodEnd);
  return incoming.some((s) => s.basis === row.basis && s.periodType === row.periodType && s.periodEnd <= end) && incoming.some((s) => s.periodEnd >= end);
};
const periodKey = (s: { basis: string; periodType: string; periodEnd: string }) => `${s.basis}|${s.periodType}|${s.periodEnd}`;

/**
 * Stores each statement version once. A figure restated by a later filing becomes a new row and the older
 * row is kept with `supersededById`, so an old thesis check can still be explained. Re-running is a no-op.
 * A stored row the source no longer gives (we changed how we read it) stops being current but is never deleted.
 */
export async function saveStatements(instrumentId: string, filingSource: string, licence: DataLicence, incoming: ProviderStatement[], replacesOthers = false): Promise<{ added: number; corrected: number; addedRefs: string[] }> {
  if (incoming.length === 0) return { added: 0, corrected: 0, addedRefs: [] };
  return db.$transaction(async (tx) => {
    await lockInstrument(tx, instrumentId);
    const refs = [...new Set(incoming.flatMap((s) => (s.filingRef ? [s.filingRef] : [])))];
    const filingIds = new Map((await tx.filing.findMany({ where: { source: filingSource, externalId: { in: refs } }, select: { id: true, externalId: true } })).map((f) => [f.externalId, f.id]));
    const stored = new Map<string, StatementPeriod[]>();
    for (const row of await tx.statementPeriod.findMany({ where: { instrumentId }, orderBy: { version: 'asc' } })) {
      const key = periodKey({ ...row, periodEnd: isoDay(row.periodEnd) });
      stored.set(key, [...(stored.get(key) ?? []), row]);
    }
    const byPeriod = new Map<string, ProviderStatement[]>();
    for (const s of incoming) byPeriod.set(periodKey(s), [...(byPeriod.get(periodKey(s)) ?? []), s]);

    const create: Prisma.StatementPeriodCreateManyInput[] = [];
    const supersede: { id: string; by: string | null }[] = [];
    const produced = new Set<string>();
    const newest = new Map<string, string>();
    let corrected = 0;
    for (const [key, list] of byPeriod) {
      const existing = stored.get(key) ?? [];
      let version = existing.reduce((max, r) => Math.max(max, r.version), 0);
      const chain: { id: string; current: string | null }[] = [];
      for (const s of list) {
        const match = existing.find((r) => versionKey({ ...r, filedAt: r.filedAt ? isoDay(r.filedAt) : null }) === versionKey(s));
        const integrity = financeEngine.checkIntegrity(s.items);
        if (match) {
          chain.push({ id: match.id, current: match.supersededById });
          // Same filing, different reading: our mapping changed, the company did not restate.
          if (!sameItems(parseItems(match.items), s.items) || match.source !== s.source || match.fiscalLabel !== s.fiscalLabel) {
            await tx.statementPeriod.update({ where: { id: match.id }, data: { items: s.items, integrity, source: s.source, fiscalLabel: s.fiscalLabel, currency: s.currency } });
            corrected += 1;
          }
          continue;
        }
        const id = randomUUID();
        version += 1;
        create.push({ id, instrumentId, basis: s.basis, periodType: s.periodType, periodEnd: toDate(s.periodEnd), fiscalLabel: s.fiscalLabel, currency: s.currency, items: s.items, integrity, source: s.source, sourceUrl: s.sourceUrl, licence, filedAt: s.filedAt ? toDate(s.filedAt) : null, filingId: s.filingRef ? (filingIds.get(s.filingRef) ?? null) : null, version });
        chain.push({ id, current: null });
      }
      for (const row of chain) produced.add(row.id);
      newest.set(key, chain[chain.length - 1].id);
      chain.forEach((row, i) => { const by = chain[i + 1]?.id ?? null; if (row.current !== by) supersede.push({ id: row.id, by }); });
    }
    // Not a correction by the company, so these are withdrawn and not followed by the new row.
    const other = (r: StatementPeriod) => sourceFamily(r.source) !== sourceFamily(incoming[0].source);
    if (replacesOthers) for (const r of [...stored.values()].flat()) if (other(r) && r.supersededById !== WITHDRAWN && !produced.has(r.id)) { supersede.push({ id: r.id, by: WITHDRAWN }); corrected += 1; }
    for (const [key, rows] of stored) {
      const latest = newest.get(key);
      if (!latest && !isCovered(incoming, rows[0])) continue;
      for (const r of rows) {
        const by = latest ?? WITHDRAWN;
        if (!produced.has(r.id) && r.supersededById !== by && !other(r)) { supersede.push({ id: r.id, by }); corrected += 1; }
      }
    }
    await tx.statementPeriod.createMany({ data: create });
    for (const s of supersede) await tx.statementPeriod.update({ where: { id: s.id }, data: { supersededById: s.by } });
    return { added: create.length, corrected, addedRefs: [...new Set(create.map((c) => c.filingId).filter((x): x is string => Boolean(x)))] };
  }, { timeout: 60_000, maxWait: 20_000 });
}
