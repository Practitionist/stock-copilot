import 'server-only';
import { createHash } from 'node:crypto';
import { RESULT_LABELS, type Citation, type InstrumentRef, type MetricPoint } from '@/contracts';
import { db } from '@/server/db';
import { saidAndReported } from '@/server/filings/said';
import { mergerBreaks, withCautions } from '@/server/finance/comparable';
import { log } from '@/server/lib/log';
import { visibleLicences } from '@/server/policy';
import { newerFiled } from '@/server/market/filed';
import { toRef } from '@/server/market/instruments';
import { companyFacts } from '@/server/market/kept';
import { mergersOf } from '@/server/market/providers/sec/india';
import { ownFigures } from '@/server/reports/private-figures';
import { basesOf } from './looks';
import { newsOf, type CompanyNews, type Known, type Reason, type SaidNews } from './news';

export { forgetUnfollowed, rememberShown } from './looks';
export { seenSchema } from './state';
export type { CompanyNews, NewsItem, Source } from './news';

/** More than this no longer fits on one short page. */
export const MOST_COMPANIES = 100;
/** Reading what a company said against what it reported takes several questions to the database. */
const MOST_SAID = 10, AT_ONCE = 6;

export interface WhatsNew {
  companies: CompanyNews[];
  /** When the page was looked at before. Null on a first visit. */
  since: string | null;
  /** Followed companies that did not fit. */ left: number;
}

/** The person's own order: portfolios as they made them with companies by name, then watchlists, then companies they only wrote reasons for. */
async function followed(userId: string): Promise<InstrumentRef[]> {
  const [portfolios, watchlists, theses] = await Promise.all([
    db.investorPortfolio.findMany({ where: { userId }, orderBy: { createdAt: 'asc' }, select: { holdings: { select: { instrument: true }, orderBy: { instrument: { name: 'asc' } } } } }),
    db.watchlist.findMany({ where: { userId }, orderBy: { createdAt: 'asc' }, select: { items: { select: { instrument: true }, orderBy: { addedAt: 'desc' } } } }),
    db.thesis.findMany({ where: { userId, status: { not: 'ARCHIVED' } }, orderBy: { createdAt: 'asc' }, select: { instrument: true } }),
  ]);
  const all = [...portfolios.flatMap((p) => p.holdings), ...watchlists.flatMap((w) => w.items), ...theses].map((x) => toRef(x.instrument));
  return [...new Map(all.map((i) => [i.id, i])).values()];
}

async function eachOf<T, R>(items: readonly T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += AT_ONCE) out.push(...(await Promise.all(items.slice(i, i + AT_ONCE).map(work))));
  return out;
}

async function reasonsOf(userId: string, ids: readonly string[]): Promise<Map<string, Reason[]>> {
  const theses = await db.thesis.findMany({ where: { userId, instrumentId: { in: [...ids] }, status: { not: 'ARCHIVED' } }, orderBy: { createdAt: 'asc' }, select: { id: true, instrumentId: true, claims: { where: { status: { in: ['HOLDS', 'WEAKENING', 'BROKEN'] } }, orderBy: { ordinal: 'asc' }, select: { id: true, text: true, status: true, checks: { where: { result: { not: 'NO_DATA' } }, orderBy: { checkedAt: 'desc' }, take: 1, select: { explanation: true, checkedAt: true, evidence: true } } } } } });
  return Map.groupBy(theses.flatMap((t) => t.claims.map((c): Reason & { company: string } => {
    const [check] = c.checks, [cited] = (Array.isArray(check?.evidence) ? check.evidence : []) as unknown as Citation[], from = cited?.provenance;
    return { company: t.instrumentId, claimId: c.id, thesisId: t.id, text: c.text, holds: c.status !== 'BROKEN', explanation: check?.explanation ?? null, checkedAt: check?.checkedAt.toISOString() ?? null, source: from?.source ? { name: from.source, url: from.sourceUrl ?? null } : null };
  })), (r) => r.company);
}

/** Of a document only a fingerprint is ever kept. The words are read from the document each time, so they go when it goes. */
const markOf = (userId: string, ...parts: (string | null)[]) => createHash('sha256').update(JSON.stringify([userId, ...parts])).digest('base64url').slice(0, 22);
async function saidOf(userId: string, ids: readonly string[]): Promise<Map<string, SaidNews[]>> {
  const documents = await db.filing.findMany({ where: { ownerUserId: userId, status: 'INDEXED', instrumentId: { in: [...ids] } }, orderBy: { createdAt: 'desc' }, select: { id: true, instrumentId: true } });
  const several = [...Map.groupBy(documents, (d) => d.instrumentId!)].filter(([, own]) => own.length > 1).slice(0, MOST_SAID);
  return new Map(await eachOf(several, async ([id, [newest]]): Promise<[string, SaidNews[]]> => {
    const view = await saidAndReported(userId, newest!.id);
    return [id, (view?.rows ?? []).flatMap((r) => {
      const last = r.targets.at(-1);
      return last?.result && last.range && r.reported ? [{ mark: markOf(userId, id, r.subject, r.due, last.result), subject: r.subject, result: RESULT_LABELS[last.result], said: last.range, reported: r.reported.figure, due: r.due, filingId: r.reported.filingId }] : [];
    })];
  }));
}

/** Ratios a bank printed itself stay beside what is worked out from a person's own report, as everywhere else. */
const besideStated = (own: readonly MetricPoint[], shared: readonly MetricPoint[]): MetricPoint[] => { const stated = shared.filter((p) => p.stated), keys = new Set(stated.map((p) => p.key)); return [...stated, ...own.filter((p) => !keys.has(p.key))]; };

/**
 * Everything new for one person, read again each time. The shared figures of a company are kept for ten minutes for
 * everyone; what belongs to the person never is, so a deleted document or holding is gone at once. Reading it does not
 * count as having looked: the page says that when it has been shown.
 */
export async function whatsNew(userId: string, now = new Date()): Promise<WhatsNew> {
  const [all, bases] = await Promise.all([followed(userId), basesOf(userId, now)]), mine = all.slice(0, MOST_COMPANIES), ids = mine.map((i) => i.id);
  if (!ids.length) return { companies: [], since: null, left: 0 };
  const [facts, own, unread, reasons, said] = await Promise.all([
    eachOf(mine, (i) => (i.coverage ? companyFacts(i.id) : Promise.resolve(null))), ownFigures(userId, ids), newerFiled(ids), reasonsOf(userId, ids),
    // It may fail on a document that is being read just now. The rest of the page does not wait for that.
    saidOf(userId, ids).catch((e: unknown) => { log.error('whats_new.said', { error: e instanceof Error ? e.name : 'unknown' }); return new Map<string, SaidNews[]>(); }),
  ]);
  // Of a company without accounts only filings are known, and those are asked for together.
  const bare = await db.filing.findMany({ where: { instrumentId: { in: mine.filter((i, n) => !facts[n]).map((i) => i.id) }, ownerUserId: null, licence: { in: visibleLicences() }, filedAt: { not: null } }, orderBy: { filedAt: 'desc' }, take: 500, select: { instrumentId: true, title: true, filedAt: true, sourceUrl: true, type: true } });
  const today = now.toISOString().slice(0, 10);
  const companies = mine.map((instrument, n) => {
    const shared = facts[n], private_ = own.get(instrument.id), points = shared?.points ?? [], anyEnd = points.find((p) => p.periodType === 'ANNUAL')?.periodEnd.slice(0, 10);
    const known: Known = {
      instrument, points: private_ ? besideStated(private_.points, points) : withCautions(points, mergerBreaks(mergersOf(instrument.id), anyEnd)), checks: private_?.flags ?? shared?.about.redFlags ?? [],
      filings: (shared?.about.filings ?? bare.filter((f) => f.instrumentId === instrument.id).map((f) => ({ ...f, filedAt: f.filedAt!.toISOString().slice(0, 10) }))).filter((f) => !('isUpload' in f && f.isUpload)).map((f) => ({ title: f.title, filedAt: f.filedAt, sourceUrl: f.sourceUrl, source: 'The filing itself', type: f.type })),
      unread: private_ ? null : unread.get(instrument.id) ?? null, reasons: reasons.get(instrument.id) ?? [], said: said.get(instrument.id) ?? [],
    };
    return newsOf(known, bases.get(instrument.id)?.state ?? null, today);
  });
  const looks = [...bases.values()].flatMap((b) => (b ? [b.at.getTime()] : []));
  return { companies, since: looks.length ? new Date(Math.max(...looks)).toISOString() : null, left: all.length - mine.length };
}

/** For a note or a line that leads to the page: how many companies have something new, and how many reasons stopped holding. */
export const countNews = ({ companies }: WhatsNew): { companies: number; reasons: number } => ({ companies: companies.filter((c) => c.items.length).length, reasons: companies.flatMap((c) => c.items).filter((i) => i.broken).length });
