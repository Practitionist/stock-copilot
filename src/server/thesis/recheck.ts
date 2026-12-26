import 'server-only';
import type { Citation, ClaimStatus, InstrumentRef, MetricPoint, Passage } from '@/contracts';
import { Prisma, type Thesis, type ThesisClaim } from '@/generated/prisma/client';
import { defaultDeps, toInstrumentRef } from '@/server/ai/deps';
import { RESERVE_MICRO_USD } from '@/server/ai/config';
import { EvidenceLedger } from '@/server/ai/evidence/ledger';
import { aiPermission } from '@/server/ai/permission';
import type { AiDeps } from '@/server/ai/types';
import { db, type Tx } from '@/server/db';
import { log } from '@/server/lib/log';
import { goneOf } from '@/server/privacy/deleted-source';
import { reportsBehind } from '@/server/reports/source';
import { notify, type NotificationSeverity } from '@/server/notifications';
import { evaluateMetricClaim, nextClaimStatus, rollUp, TREND_PERIODS, type Operator } from './check';
import { checkTextClaim, needsAi } from './text-check';

export interface CheckOptions { /** Stop starting new checks after this time (epoch ms). The next run picks up the rest. */ deadline?: number; deps?: AiDeps; /** Tests inject a runtime and skip the key check. */ configured?: boolean }
export type CheckedClaim = Pick<ThesisClaim, 'id' | 'text' | 'kind' | 'metricKey' | 'operator' | 'threshold' | 'periodType'>;
type ThesisRow = Thesis & { claims: ThesisClaim[]; instrument: Parameters<typeof toInstrumentRef>[0] };
export interface NewCheck { claimId: string; result: Exclude<ClaimStatus, 'UNCHECKED'>; observed: number | null; explanation: string; evidence: Citation[]; runId: string | null }
/** The person's own documents a result rests on. Only those can be deleted at any moment. */
const sourcesOf = (c: NewCheck) => c.evidence.flatMap((e) => (e.type === 'passage' ? (e.provenance.licence === 'USER' ? [e.filingId] : []) : reportsBehind(e.provenance.source)));

function checkMetric(claim: CheckedClaim, instrument: InstrumentRef, points: readonly MetricPoint[]): NewCheck {
  const mine = points.filter((p) => p.periodType === (claim.periodType ?? 'ANNUAL'));
  const r = evaluateMetricClaim({ metricKey: claim.metricKey!, operator: claim.operator as Operator, threshold: claim.threshold!, text: claim.text }, mine);
  const ledger = new EvidenceLedger();
  const fact = r.point && r.observed !== null ? ledger.addMetric(instrument, r.point) : null;
  return { claimId: claim.id, result: r.result, observed: r.observed, explanation: r.explanation, evidence: fact ? ledger.citations([{ text: '', citationIds: [fact.id] }]) : [], runId: null };
}

/** Every check that code can do alone. The figures for all reasons are read in one go. */
export async function checkByCode(claims: readonly CheckedClaim[], instrument: InstrumentRef, deps: AiDeps): Promise<NewCheck[]> {
  const measured = claims.filter((c) => c.kind === 'METRIC');
  if (!measured.length) return [];
  const points = await deps.market.getMetrics(instrument.id, [...new Set(measured.map((c) => c.metricKey!))], { limit: TREND_PERIODS + 1 });
  return measured.map((c) => checkMetric(c, instrument, points));
}

/** Why filings cannot be read for this person right now, or null. Asked once for all of a thesis's written reasons. */
export async function readingBlocked(userId: string, options: CheckOptions): Promise<string | null> {
  const permission = await aiPermission({ userId, reserveMicroUsd: RESERVE_MICRO_USD.task, configured: options.configured });
  return permission.ok ? null : permission.text;
}
export const unread = (claim: CheckedClaim, why: string): NewCheck => ({ claimId: claim.id, observed: null, ...needsAi(why) });

/** A new filing is read on its own. Any other trigger looks at whatever filings this user can see. */
async function readClaim(thesis: ThesisRow, claim: ThesisClaim, instrument: InstrumentRef, filingId: string | null, options: CheckOptions, deps: AiDeps): Promise<NewCheck> {
  const passages: Passage[] = await deps.filings.search({ query: claim.text, instrumentIds: [thesis.instrumentId], ...(filingId ? { filingIds: [filingId] } : {}), viewerId: thesis.userId, limit: 5, allowEmbedding: true });
  return { claimId: claim.id, observed: null, ...await checkTextClaim({ userId: thesis.userId, instrument, claim: claim.text, passages, configured: options.configured }, deps) };
}

export const toCheckRow = (c: NewCheck, triggerKey: string) => ({ claimId: c.claimId, triggerKey, result: c.result, observed: c.observed, explanation: c.explanation, evidence: c.evidence as unknown as Prisma.InputJsonValue, runId: c.runId });
/** Sets several reasons' statuses in one statement. */
export async function setClaimStatuses(tx: Tx, statuses: ReadonlyMap<string, ClaimStatus>): Promise<void> {
  if (!statuses.size) return;
  const rows = Prisma.join([...statuses].map(([id, status]) => Prisma.sql`(${id}::text, ${status}::text)`));
  await tx.$executeRaw`UPDATE thesis_claims AS c SET status = v.status FROM (VALUES ${rows}) AS v (id, status) WHERE c.id = v.id`;
}

const SEVERITY: Record<string, NotificationSeverity> = { BROKEN: 'ACTION', WATCH: 'WATCH', INTACT: 'INFO', DRAFT: 'INFO' };
const CHANGE_TEXT: Record<string, string> = { BROKEN: 'one of your reasons no longer holds', WATCH: 'one of your reasons is getting weaker', INTACT: 'your reasons hold again', DRAFT: 'your reasons cannot be checked right now' };
const FIRST_TEXT: Record<string, string> = { BROKEN: 'checked for the first time, and one of your reasons does not hold', WATCH: 'checked for the first time, and one of your reasons is close to your limit', INTACT: 'checked for the first time, and your reasons hold' };
const RANK: Record<ClaimStatus, number> = { UNCHECKED: 0, NO_DATA: 0, HOLDS: 0, WEAKENING: 1, BROKEN: 2 };

/** What a check depends on. If it differs from what was checked, the result belongs to a limit that is gone. */
const asked = (c: CheckedClaim) => JSON.stringify([c.text, c.metricKey, c.operator, c.threshold, c.periodType]);

/** Runs the checks that have not been done for this trigger, then settles the thesis status. Repeating it changes nothing. */
export async function checkThesis(thesis: ThesisRow, triggerKey: string, options: CheckOptions & { filingId?: string | null; /** False when the person sees the result on screen. */ notifyUser?: boolean; /** False when only numbers changed, so no filing needs reading. */ readText?: boolean; /** Set when it runs again because a limit was edited meanwhile. */ again?: boolean } = {}): Promise<{ checked: number; changed: boolean }> {
  const deps = options.deps ?? defaultDeps();
  const instrument = toInstrumentRef(thesis.instrument);
  // Nobody can have done a check for a trigger that was made up a moment ago.
  const done = triggerKey.startsWith('manual:') ? new Set<string>() : new Set((await db.thesisCheck.findMany({ where: { triggerKey, claimId: { in: thesis.claims.map((c) => c.id) } }, select: { claimId: true } })).map((c) => c.claimId));
  const open = thesis.claims.filter((c) => !done.has(c.id));
  const written = options.readText === false ? [] : open.filter((c) => c.kind !== 'METRIC');
  const [byCode, blocked] = await Promise.all([options.deadline && Date.now() > options.deadline ? [] : checkByCode(open, instrument, deps), written.length ? readingBlocked(thesis.userId, options) : null]);
  const read: NewCheck[] = [...byCode];
  for (const claim of written) {
    // What is done so far is saved below; the rest has no row for this trigger, so the next run does it.
    if (options.deadline && Date.now() > options.deadline) break;
    read.push(blocked !== null ? unread(claim, blocked) : await readClaim(thesis, claim, instrument, options.filingId ?? null, options, deps));
  }

  const first = await db.$transaction(async (tx) => {
    // First, in the order a deletion takes them. What rests on a document that was deleted meanwhile is not saved.
    const gone = new Set(await goneOf(tx, [...new Set(read.flatMap(sourcesOf))])), fresh = read.filter((c) => !sourcesOf(c).some((id) => gone.has(id)));
    // One settling at a time per thesis, so two triggers cannot both announce the same change.
    const [locked] = await tx.$queryRaw<{ status: Thesis['status'] }[]>`SELECT status::text AS status FROM theses WHERE id = ${thesis.id} FOR UPDATE`;
    if (!locked || locked.status === 'ARCHIVED') return { checked: 0, changed: false, stale: false };
    const claims = await tx.thesisClaim.findMany({ where: { thesisId: thesis.id }, select: { id: true, status: true, text: true, kind: true, metricKey: true, operator: true, threshold: true, periodType: true }, orderBy: { ordinal: 'asc' } });
    // A reason can be edited or removed while it is being checked. A result for the old limit must not count for the new one.
    const still = new Map(claims.map((c) => [c.id, asked(c)])), was = new Map(thesis.claims.map((c) => [c.id, asked(c)]));
    const stale = fresh.some((c) => still.has(c.claimId) && still.get(c.claimId) !== was.get(c.claimId));
    let news = fresh.filter((c) => still.get(c.claimId) === was.get(c.claimId));
    // Prices change daily. A price check that found nothing new is not worth a line in the history.
    if (triggerKey.startsWith('price:') && news.length) {
      const last = await tx.thesisCheck.findMany({ where: { claimId: { in: news.map((c) => c.claimId) } }, distinct: ['claimId'], orderBy: [{ claimId: 'asc' }, { checkedAt: 'desc' }], select: { claimId: true, result: true, observed: true, explanation: true } });
      news = news.filter((c) => { const l = last.find((x) => x.claimId === c.claimId); return !l || l.result !== c.result || l.observed !== c.observed || l.explanation !== c.explanation; });
    }
    const added = news.length ? new Set((await tx.thesisCheck.createManyAndReturn({ skipDuplicates: true, data: news.map((c) => toCheckRow(c, triggerKey)), select: { claimId: true } })).map((c) => c.claimId)) : new Set<string>();
    const settled = claims.map((c) => { const n = added.has(c.id) ? news.find((x) => x.claimId === c.id) : undefined; const before = c.status as ClaimStatus; return { ...c, before, after: n ? nextClaimStatus(before, n.result) : before }; });
    await setClaimStatuses(tx, new Map(settled.filter((c) => c.after !== c.before).map((c) => [c.id, c.after])));
    const status = rollUp(settled.map((c) => c.after));
    const changed = status !== locked.status;
    if (changed || added.size) await tx.thesis.update({ where: { id: thesis.id }, data: { status, ...(added.size ? { lastCheckedAt: new Date() } : {}) }, select: { id: true } });
    // A second reason can break while the thesis is already broken. The inbox promises to say so.
    const worse = settled.filter((c) => RANK[c.after] > RANK[c.before]);
    if ((changed || worse.length) && options.notifyUser !== false) {
      const cause = worse.sort((a, b) => RANK[b.after] - RANK[a.after])[0] ?? settled.find((c) => c.after === (status === 'BROKEN' ? 'BROKEN' : 'WEAKENING'));
      const about = !changed && worse.length ? (cause!.after === 'BROKEN' ? 'BROKEN' : 'WATCH') : status;
      const text = locked.status === 'DRAFT' ? FIRST_TEXT[about] : CHANGE_TEXT[about];
      await notify([{ userId: thesis.userId, type: 'THESIS_CHANGED', severity: SEVERITY[about], href: `/theses/${thesis.id}`, dedupeKey: `thesis:${thesis.id}:${triggerKey}:${status}${changed ? '' : `:${cause!.id}`}`, title: `${instrument.name}: ${text}`, body: cause ? `You wrote: ${cause.text}` : `Thesis: ${thesis.title}` }], tx);
    }
    return { checked: added.size, changed, stale };
  }, { maxWait: 10_000, timeout: 20_000 });
  if (!first.stale || options.again) return { checked: first.checked, changed: first.changed };
  // The edit may have been checked against figures from before this trigger, so the new limit gets its own check.
  const now = await db.thesis.findUnique({ where: { id: thesis.id }, relationLoadStrategy: 'join', include: { claims: { orderBy: { ordinal: 'asc' } }, instrument: true } });
  const next = now ? await checkThesis(now, triggerKey, { ...options, readText: false, again: true }) : { checked: 0, changed: false };
  return { checked: first.checked + next.checked, changed: first.changed || next.changed };
}

const PAGE = 100;
/** Called after a filing or statement lands. One thesis failing never stops the others; the job can simply run again. */
export async function recheckForInstrument(instrumentId: string, triggerKey: string, options: CheckOptions = {}): Promise<{ checked: number; changed: number }> {
  const filing = await db.filing.findUnique({ where: { id: triggerKey }, select: { id: true, ownerUserId: true } });
  const total = { checked: 0, changed: 0, failed: 0 };
  let cursor: string | undefined;
  for (;;) {
    const page = await db.thesis.findMany({
      // Someone's private upload is evidence for that person only.
      where: { instrumentId, status: { not: 'ARCHIVED' }, ...(filing?.ownerUserId ? { userId: filing.ownerUserId } : {}) },
      relationLoadStrategy: 'join', include: { claims: { orderBy: { ordinal: 'asc' } }, instrument: true }, orderBy: { id: 'asc' }, take: PAGE, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    for (const thesis of page) {
      if (options.deadline && Date.now() > options.deadline) return { checked: total.checked, changed: total.changed };
      try {
        const r = await checkThesis(thesis, triggerKey, { ...options, filingId: filing?.id ?? null, readText: filing !== null });
        total.checked += r.checked;
        if (r.changed) total.changed += 1;
      } catch (e) {
        total.failed += 1;
        log.error('thesis.check_failed', { thesisId: thesis.id, error: e instanceof Error ? e.name : 'unknown' });
      }
    }
    if (page.length < PAGE) break;
    cursor = page[page.length - 1].id;
  }
  log.info('thesis.rechecked', { instrumentId, ...total });
  return { checked: total.checked, changed: total.changed };
}
