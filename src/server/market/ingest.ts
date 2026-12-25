import 'server-only';
import type { Instrument } from '@/generated/prisma/client';
import { db } from '@/server/db';
import { AppError } from '@/server/lib/errors';
import { recomputeMetrics } from './metrics';
import { resolveProvider } from './providers/router';
import { isoDay, saveFilings, saveStatements, toDate } from './statements';

export interface IngestResult {
  instrumentId: string; statementsAdded: number; statementsCorrected: number; newFilingIds: string[]; eventsAdded: number; barsAdded: number; metricsAvailable: number;
  /** What could not be loaded and why, in words fit for an admin screen. */
  skipped: string[];
}

/** Loads everything our providers offer for one company, then recomputes its metrics. Safe to repeat. */
export async function ingestMarketData(instrumentId: string): Promise<IngestResult> {
  let instrument: Instrument | null = await db.instrument.findUnique({ where: { id: instrumentId } });
  if (!instrument) throw new AppError('NOT_FOUND', 'We do not know this company.');
  const skipped: string[] = [];

  const profile = resolveProvider('profile', instrument);
  if (profile.provider) {
    const p = await profile.run(instrument);
    if (p) instrument = await db.instrument.update({ where: { id: instrumentId }, data: { ...(p.entityType ? { entityType: p.entityType } : {}), ...(p.sector ? { sector: p.sector } : {}), ...(p.industry ? { industry: p.industry } : {}), ...(p.about ? { about: p.about, aboutSource: p.aboutSource } : {}) } });
  } else skipped.push(`Profile: ${profile.reason}`);

  const newRefs: { source: string; ref: string }[] = [];
  const track = (source: string, refs: string[]) => newRefs.push(...refs.map((ref) => ({ source, ref })));

  // Filings first, so statements can link to the document they came from.
  const filings = resolveProvider('filings', instrument);
  if (filings.provider) track(filings.provider.id, await saveFilings(instrumentId, filings.provider.id, filings.provider.licence, await filings.run(instrument)));
  else skipped.push(`Filings: ${filings.reason}`);

  let added = 0, corrected = 0;
  const statements = resolveProvider('statements', instrument);
  if (statements.provider) {
    const { id, licence } = statements.provider;
    const bundle = await statements.run(instrument);
    track(id, await saveFilings(instrumentId, id, licence, bundle.filings));
    ({ added, corrected } = await saveStatements(instrumentId, id, licence, bundle.statements, bundle.replacesOthers));
    if (bundle.statements.length === 0) skipped.push('Statements: the source has no structured statements for this company.');
  } else skipped.push(`Statements: ${statements.reason}`);

  let eventsAdded = 0;
  const events = resolveProvider('events', instrument);
  if (events.provider) {
    const { id: source, licence } = events.provider;
    const list = await events.run(instrument);
    eventsAdded = (await db.corporateEvent.createMany({ data: list.map((e) => ({ instrumentId, type: e.type, title: e.title, date: toDate(e.date), source, sourceUrl: e.sourceUrl, licence })), skipDuplicates: true })).count;
  }

  const shareholding = resolveProvider('shareholding', instrument);
  if (shareholding.provider) {
    const { id: source, licence } = shareholding.provider;
    for (const s of await shareholding.run(instrument)) {
      const data = { promoterPct: s.promoterPct, promoterPledgedPct: s.promoterPledgedPct, fiiPct: s.fiiPct, diiPct: s.diiPct, publicPct: s.publicPct, source, sourceUrl: s.sourceUrl, licence };
      const key = { instrumentId, periodEnd: toDate(s.periodEnd) };
      await db.shareholdingPeriod.upsert({ where: { instrumentId_periodEnd: key }, create: { ...key, ...data }, update: data });
    }
  }

  const barsAdded = await ingestBars(instrument, skipped);
  const metrics = await recomputeMetrics(instrumentId);
  const newFilingIds = newRefs.length === 0 ? [] : (await db.filing.findMany({ where: { OR: newRefs.map(({ source, ref }) => ({ source, externalId: ref })) }, select: { id: true }, orderBy: { filedAt: 'desc' } })).map((f) => f.id);
  return { instrumentId, statementsAdded: added, statementsCorrected: corrected, newFilingIds, eventsAdded, barsAdded, metricsAvailable: metrics.available, skipped };
}

async function ingestBars(instrument: Instrument, skipped: string[]): Promise<number> {
  const found = resolveProvider('bars', instrument);
  if (!found.provider) { skipped.push(`Prices: ${found.reason}`); return 0; }
  const { id: source, licence } = found.provider;
  const newest = await db.priceBar.findFirst({ where: { instrumentId: instrument.id, source }, orderBy: { date: 'desc' }, select: { date: true } });
  const now = Date.now();
  // Re-reads the last week so late corrections are picked up.
  const from = new Date(newest ? newest.date.getTime() - 7 * 86_400_000 : now - 5 * 365 * 86_400_000);
  const bars = await found.run(instrument, isoDay(from), isoDay(new Date(now)));
  await db.$transaction([
    db.priceBar.deleteMany({ where: { instrumentId: instrument.id, date: { in: bars.map((b) => toDate(b.date)) } } }),
    db.priceBar.createMany({ data: bars.map((b) => ({ instrumentId: instrument.id, date: toDate(b.date), open: b.open, high: b.high, low: b.low, close: b.close, adjClose: b.adjClose, volume: BigInt(b.volume), source, licence })), skipDuplicates: true }),
  ]);
  return bars.length;
}
