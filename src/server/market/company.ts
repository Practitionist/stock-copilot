import 'server-only';
import type { CompanyEvent, CompanyView, GuidanceView, InstrumentRef, MetricPoint, MetricSeries } from '@/contracts';
import { METRICS } from '@/contracts';
import type { Instrument } from '@/generated/prisma/client';
import { currencyName } from '@/lib/format';
import { db } from '@/server/db';
import { listFilings, toFilingSummary } from '@/server/filings/list';
import { visibleLicences } from '@/server/policy';
import { toRef } from './instruments';
import { getMetrics, getRedFlags, latestPeriods } from './metrics';
import { getQuote, noQuoteReason } from './prices';
import { resolveProvider } from './providers/router';
import { filerOfUsListing, indianFiler, indianFilerGaps, isIndianFilerSource } from './providers/sec/india';
import { isoDay } from './statements';

async function peersOf(i: Instrument): Promise<InstrumentRef[]> {
  if (!i.sector) return [];
  const where = { sector: i.sector, coverage: true, country: i.country, id: { not: i.id } };
  const orderBy = [{ phase: 'asc' as const }, { name: 'asc' as const }];
  // Twelve from the sector are enough to fill six places even when all six of the closest are among them.
  const [close, sector] = await Promise.all([
    i.industry ? db.instrument.findMany({ where: { ...where, industry: i.industry }, orderBy, take: 6 }) : [],
    db.instrument.findMany({ where, orderBy, take: 12 }),
  ]);
  return [...close, ...sector.filter((s) => !close.some((c) => c.id === s.id))].slice(0, 6).map(toRef);
}

async function eventsOf(id: string): Promise<CompanyEvent[]> {
  const rows = await db.corporateEvent.findMany({ where: { instrumentId: id, licence: { in: visibleLicences() } }, orderBy: { date: 'desc' }, take: 30 });
  return rows.map((e) => ({ id: e.id, type: e.type, title: e.title, date: isoDay(e.date), provenance: { source: e.source, sourceUrl: e.sourceUrl, asOf: isoDay(e.date), licence: e.licence } }));
}

const GUIDANCE_STATUS = ['OPEN', 'MET', 'MISSED', 'DROPPED', 'UNVERIFIABLE'] as const;
async function guidanceOf(id: string): Promise<GuidanceView[]> {
  // Guidance from someone's private upload must never reach a shared page.
  const rows = await db.guidanceItem.findMany({ where: { instrumentId: id, filing: { ownerUserId: null, licence: { in: visibleLicences() } } }, include: { filing: true }, orderBy: { createdAt: 'desc' }, take: 50 });
  return rows.map((g) => {
    const resolution = g.resolution && typeof g.resolution === 'object' && !Array.isArray(g.resolution) ? g.resolution.explanation : null;
    return { id: g.id, topic: g.topic, quote: g.quote, targetPeriod: g.targetPeriod, status: GUIDANCE_STATUS.find((s) => s === g.status) ?? 'OPEN', explanation: typeof resolution === 'string' ? resolution : null, filing: toFilingSummary(g.filing) };
  });
}

/** Same rule as `isLatest` in storage. */
function latestAnnual(history: MetricPoint[]): MetricPoint | null {
  const annual = history.filter((p) => p.periodType === 'ANNUAL');
  const end = annual[0] ? latestPeriods(annual).get(`${annual[0].key}|ANNUAL`) : undefined;
  return annual.find((p) => p.periodEnd === end) ?? null;
}

const FIFTEEN_MONTHS = 456 * 86_400_000;

export async function getCompany(id: string): Promise<CompanyView | null> {
  // Everything is asked for at once: the database is far away, so each question that waits for another is felt.
  const found = db.instrument.findUnique({ where: { id } }).then((r) => r);
  const [row, quote, points, redFlags, filings, events, guidance, peers, periods] = await Promise.all([
    found, getQuote(id), getMetrics(id), getRedFlags(id), listFilings(id, null), eventsOf(id), guidanceOf(id), found.then((r) => (r ? peersOf(r) : [])),
    db.statementPeriod.findMany({ where: { instrumentId: id, supersededById: null, licence: { in: visibleLicences() } }, omit: { items: true }, orderBy: { periodEnd: 'desc' } }),
  ]);
  if (!row) return null;
  // Same rule as `statementBasis`: group accounts when there are any.
  const basis = periods.some((s) => s.basis === 'CONSOLIDATED') ? 'CONSOLIDATED' : (periods[0]?.basis ?? null);
  const reason = quote ? null : noQuoteReason(row);
  const metrics = METRICS.filter((d) => (d.appliesTo as readonly string[]).includes(row.entityType)).map((definition): MetricSeries => {
    const history = points.filter((p) => p.key === definition.key);
    return { definition, latest: latestAnnual(history), history };
  });

  const gaps: string[] = [];
  if (reason) gaps.push(`Price: ${reason}`);
  if (!basis) {
    const source = resolveProvider('statements', row);
    const home = filerOfUsListing(id);
    if (home) gaps.push(`This is the US-traded unit of an Indian company. Its figures are shown under ${home.instrumentId}.`);
    else gaps.push(`Financial statements: ${source.provider ? 'they have not been loaded for this company yet.' : source.reason}`);
  } else {
    const current = periods.filter((s) => s.basis === basis).slice(0, 12);
    if (basis === 'STANDALONE') gaps.push('Only standalone accounts are available. Subsidiaries are not included.');
    const filer = current[0] && isIndianFilerSource(current[0].source) ? indianFiler(id) : null;
    if (filer) gaps.push(...indianFilerGaps(filer));
    const newestAnnual = current.find((s) => s.periodType === 'ANNUAL')?.periodEnd;
    const unread = await db.filing.findFirst({ where: { instrumentId: id, type: 'ANNUAL_REPORT', ownerUserId: null, licence: { in: visibleLicences() }, ...(newestAnnual ? { periodEnd: { gt: newestAnnual } } : {}) }, orderBy: { periodEnd: 'desc' } });
    if (unread?.periodEnd && newestAnnual) gaps.push(`The annual report for the year to ${isoDay(unread.periodEnd)} has been filed, but its figures are not in the public data we read yet. The newest full year shown ended ${isoDay(newestAnnual)}.`);
    else if (current[0] && Date.now() - current[0].periodEnd.getTime() > FIFTEEN_MONTHS) gaps.push(`The newest accounts we hold are for the period ended ${isoDay(current[0].periodEnd)}.`);
    if (current[0] && current[0].currency !== row.currency) gaps.push(`The company reports in ${currencyName(current[0].currency)}, so amounts are shown in ${currencyName(current[0].currency)}. The share trades in ${currencyName(row.currency)}, so measures that use the price are not calculated.`);
    const failing = current.filter((s) => Array.isArray(s.integrity) && s.integrity.length > 0);
    if (failing.length > 0) gaps.push(`Some figures do not add up in the source data for ${failing.map((s) => s.fiscalLabel).join(', ')}. Check them against the filing.`);
  }
  if (row.country === 'IN' && !points.some((p) => p.key === 'promoter_holding' && p.value !== null)) gaps.push('Promoter holding and pledge data are not available.');
  if (filings.length > 0 && !filings.some((f) => f.status === 'INDEXED')) gaps.push('The text of this company’s filings has not been read yet, so it cannot be searched.');

  return {
    instrument: toRef(row),
    about: row.about && row.aboutSource ? { text: row.about, provenance: { source: row.aboutSource, sourceUrl: null, asOf: isoDay(row.updatedAt), licence: row.country === 'US' ? 'PUBLIC' : 'COMMERCIAL' } } : null,
    quote, quoteUnavailableReason: reason, metrics, redFlags, filings, events, guidance, peers, dataGaps: gaps,
  };
}
