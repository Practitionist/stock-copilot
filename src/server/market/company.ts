import 'server-only';
import type { CompanyEvent, CompanyView, GuidanceView, InstrumentRef, MetricPoint, MetricSeries, StatementLines } from '@/contracts';
import { METRICS } from '@/contracts';
import type { Instrument } from '@/generated/prisma/client';
import { currencyName } from '@/lib/format';
import { db } from '@/server/db';
import { listFilings, toFilingSummary } from '@/server/filings/list';
import { visibleLicences } from '@/server/policy';
import { toRef } from './instruments';
import { basisOf, flagsOf, latestPeriods, PERIODS, pointsOf } from './metrics';
import { lastBars, noQuoteReason, quoteOf } from './prices';
import { resolveProvider } from './providers/router';
import { annualReportGaps, isAnnualReportSource } from './providers/annual-reports/figures';
import { filerOfUsListing, indianFiler, indianFilerGaps, isIndianFilerSource } from './providers/sec/india';
import { toStatementLines } from './statement-lines';
import { isoDay } from './statements';

type Near = Pick<Instrument, 'id' | 'sector' | 'industry' | 'country'>;
async function peersOf(i: Near): Promise<InstrumentRef[]> {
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

/** Everything we hold about a company that is the same for every reader. Newest first, and plain data, so it can be kept. */
export interface CompanyFacts { about: Omit<CompanyView, 'metrics'>; /** Every period of every measure. */ points: MetricPoint[]; /** Every period of the accounts we show, yearly and quarterly. */ lines: StatementLines[] }
export interface CompanyPage { company: CompanyView; /** Newest first, as far back as the charts go. */ annual: StatementLines[]; quarterly: StatementLines[] }
export const loadCompany = async (id: string): Promise<CompanyPage | null> => pageOf(await loadFacts(id));
export const getCompany = async (id: string): Promise<CompanyView | null> => (await loadCompany(id))?.company ?? null;

/** The part of the facts that screens show. */
export function pageOf(facts: CompanyFacts | null): CompanyPage | null {
  if (!facts) return null;
  const { about, points, lines } = facts;
  const metrics = METRICS.filter((d) => (d.appliesTo as readonly string[]).includes(about.instrument.entityType)).map((definition): MetricSeries => {
    const mine = points.filter((p) => p.key === definition.key);
    const history = (['ANNUAL', 'QUARTER'] as const).flatMap((t) => mine.filter((p) => p.periodType === t).slice(0, PERIODS)).sort((a, b) => b.periodEnd.localeCompare(a.periodEnd));
    return { definition, latest: latestAnnual(history), history };
  });
  const linesOf = (type: 'ANNUAL' | 'QUARTER', limit: number) => lines.filter((l) => l.periodType === type).slice(0, limit);
  return { company: { ...about, metrics }, annual: linesOf('ANNUAL', 8), quarterly: linesOf('QUARTER', 13) };
}

/** `near`: what is already known about the company, so its peers need not wait for its row. Reads the better part of a megabyte: screens use kept.ts. */
export async function loadFacts(id: string, near?: Omit<Near, 'id'>): Promise<CompanyFacts | null> {
  // Everything is asked for at once: the database is far away, so each question that waits for another is felt.
  const found = db.instrument.findUnique({ where: { id } }).then((r) => r);
  // Each table is read once: the same rows give the figures, the flags and the statements.
  const [row, bars, stored, statements, filings, events, guidance, peers, newestReport] = await Promise.all([
    found, lastBars(id), db.metricValue.findMany({ where: { instrumentId: id }, omit: { id: true, instrumentId: true, computedAt: true }, orderBy: [{ periodEnd: 'desc' }, { key: 'asc' }] }),
    db.statementPeriod.findMany({ where: { instrumentId: id, licence: { in: visibleLicences() } }, orderBy: [{ periodEnd: 'desc' }, { version: 'asc' }] }),
    listFilings(id, null), eventsOf(id), guidanceOf(id), near ? peersOf({ id, ...near }) : found.then((r) => (r ? peersOf(r) : [])),
    db.filing.findFirst({ where: { instrumentId: id, type: 'ANNUAL_REPORT', ownerUserId: null, licence: { in: visibleLicences() }, periodEnd: { not: null } }, orderBy: { periodEnd: 'desc' }, select: { periodEnd: true } }),
  ]);
  if (!row) return null;
  const quote = quoteOf(row.currency, bars), points = pointsOf(row, stored, Infinity), redFlags = flagsOf(row.entityType, stored.toReversed(), statements);
  const periods = statements.filter((s) => s.supersededById === null);
  const basis = basisOf(periods);
  const reason = quote ? null : noQuoteReason(row);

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
    else if (current[0] && isAnnualReportSource(current[0].source)) gaps.push(...annualReportGaps(id), ...(indianFiler(id)?.notes ?? []));
    const newestAnnual = current.find((s) => s.periodType === 'ANNUAL')?.periodEnd;
    const unread = newestAnnual && newestReport?.periodEnd && newestReport.periodEnd > newestAnnual ? newestReport : null;
    if (unread?.periodEnd && newestAnnual) gaps.push(`The annual report for the year to ${isoDay(unread.periodEnd)} has been filed, but its figures are not in the public data we read yet. The newest full year shown ended ${isoDay(newestAnnual)}.`);
    else if (current[0] && Date.now() - current[0].periodEnd.getTime() > FIFTEEN_MONTHS) gaps.push(`The newest accounts we hold are for the period ended ${isoDay(current[0].periodEnd)}.`);
    if (current[0] && current[0].currency !== row.currency) gaps.push(`The company reports in ${currencyName(current[0].currency)}, so amounts are shown in ${currencyName(current[0].currency)}. The share trades in ${currencyName(row.currency)}, so measures that use the price are not calculated.`);
    const failing = current.filter((s) => Array.isArray(s.integrity) && s.integrity.length > 0);
    if (failing.length > 0) gaps.push(`Some figures do not add up in the source data for ${failing.map((s) => s.fiscalLabel).join(', ')}. Check them against the filing.`);
  }
  if (points.some((p) => p.stated)) gaps.push(`${METRICS.filter((d) => points.some((p) => p.stated && p.key === d.key)).map((d) => d.label).join(', ')}: as the bank states them itself under Indian (RBI) rules, for the bank alone. We did not work them out.`);
  if (row.country === 'IN' && !points.some((p) => p.key === 'promoter_holding' && p.value !== null)) gaps.push('Promoter holding and pledge data are not available.');
  if (filings.length > 0 && !filings.some((f) => f.status === 'INDEXED')) gaps.push('The text of this company’s filings has not been read yet, so it cannot be searched.');

  const about: CompanyFacts['about'] = {
    instrument: toRef(row),
    about: row.about && row.aboutSource ? { text: row.about, provenance: { source: row.aboutSource, sourceUrl: null, asOf: isoDay(row.updatedAt), licence: row.country === 'US' ? 'PUBLIC' : 'COMMERCIAL' } } : null,
    quote, quoteUnavailableReason: reason, redFlags, filings, events, guidance, peers, dataGaps: gaps,
  };
  return { about, points, lines: periods.filter((s) => s.basis === basis).map(toStatementLines) };
}
