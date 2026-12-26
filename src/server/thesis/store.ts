import 'server-only';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { citationSchema, claimInputSchema, METRIC_BY_KEY, thesisInputSchema, type ClaimStatus, type ClaimView, type ThesisInput, type ThesisView } from '@/contracts';
import { Prisma } from '@/generated/prisma/client';
import { defaultDeps, toInstrumentRef } from '@/server/ai/deps';
import { currentPlan } from '@/server/billing/subscriptions';
import { db, type Tx } from '@/server/db';
import { AppError } from '@/server/lib/errors';
import { forgetUnfollowed } from '@/server/whats-new/looks';
import { nextClaimStatus, rollUp } from './check';
import { checkByCode, checkThesis, readingBlocked, setClaimStatuses, toCheckRow, unread, type CheckOptions, type NewCheck } from './recheck';
import { limitNote } from './limit-note';
import { NOT_COUNTED, slotProblem } from './slots';

export const thesisUpdateSchema = z.object({
  title: thesisInputSchema.shape.title.optional(), summary: thesisInputSchema.shape.summary.optional(), claims: thesisInputSchema.shape.claims.optional(), archived: z.boolean().optional(),
}).refine((v) => Object.keys(v).length > 0, 'Nothing to change');
export type ThesisUpdate = z.infer<typeof thesisUpdateSchema>;

const HISTORY = 20;
const include = { instrument: true, claims: { orderBy: { ordinal: 'asc' }, include: { checks: { orderBy: { checkedAt: 'desc' }, take: HISTORY } } } } satisfies Prisma.ThesisInclude;
type Row = Prisma.ThesisGetPayload<{ include: typeof include }>;
const evidenceSchema = z.array(citationSchema).catch([]);

const toView = (t: Row): ThesisView => ({
  id: t.id, instrument: toInstrumentRef(t.instrument), title: t.title, summary: t.summary, status: t.status, lastCheckedAt: t.lastCheckedAt?.toISOString() ?? null, createdAt: t.createdAt.toISOString(),
  claims: t.claims.map((c): ClaimView => ({
    id: c.id, text: c.text, kind: c.kind === 'METRIC' ? 'METRIC' : 'TEXT', metricKey: c.metricKey, operator: c.operator, threshold: c.threshold, periodType: c.periodType, status: c.status as ClaimStatus,
    history: c.checks.map((k) => ({ result: k.result as ClaimStatus, observed: k.observed, explanation: k.explanation, evidence: evidenceSchema.parse(k.evidence), checkedAt: k.checkedAt.toISOString() })),
  })),
});

const missing = () => new AppError('NOT_FOUND', 'We could not find that thesis.');
async function ownRow(userId: string, id: string): Promise<Row> {
  const row = await db.thesis.findFirst({ where: { id, userId }, include, relationLoadStrategy: 'join' });
  if (!row) throw missing();
  return row;
}

type ClaimInput = z.infer<typeof claimInputSchema>;
const claimData = (c: ClaimInput) => (c.kind === 'METRIC'
  ? { text: c.text, kind: 'METRIC', metricKey: c.metricKey, operator: c.operator, threshold: c.threshold, periodType: c.periodType }
  : { text: c.text, kind: 'TEXT', metricKey: null, operator: null, threshold: null, periodType: null });
const claimKey = (c: { text: string; kind: string; metricKey: string | null; operator: string | null; threshold: number | null; periodType: string | null }) => JSON.stringify([c.kind, c.text, c.metricKey, c.operator, c.threshold, c.periodType]);

function assertApplies(claims: readonly ClaimInput[], entityType: string) {
  for (const c of claims) {
    const metric = c.kind === 'METRIC' ? METRIC_BY_KEY.get(c.metricKey) : null;
    if (metric && !(metric.appliesTo as readonly string[]).includes(entityType)) throw new AppError('INVALID_INPUT', `${metric.label} does not apply to this kind of company. Choose another measure.`);
  }
}

type Status = Row['status'];
/** Holds a per-user lock while the plan limit is checked and used, so two tabs cannot both take the last place. */
async function withPlace<T>(userId: string, limit: number, next: Status, exceptId: string | null, work: (tx: Tx) => Promise<T>): Promise<T> {
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`thesis-slot:${userId}`}, 0))`;
    const [held] = await tx.$queryRaw<{ active: number; unchecked: number }[]>`
      SELECT count(*) FILTER (WHERE status::text <> ALL(${[...NOT_COUNTED]}))::int AS active, count(*) FILTER (WHERE status = 'DRAFT')::int AS unchecked
      FROM theses WHERE user_id = ${userId} AND id IS DISTINCT FROM ${exceptId}`;
    const problem = slotProblem(next, { ...held, limit });
    if (problem) throw new AppError('PLAN_LIMIT', problem, { used: held.active, limit });
    return work(tx);
  }, { maxWait: 10_000, timeout: 20_000 });
}

type Draft = ReturnType<typeof claimData> & { id: string; status: ClaimStatus };
/**
 * Checks everything that needs no reading before anything is saved, so the thesis is stored once, with its result.
 * `reading` says that written reasons are still to be read by AI, which happens after the save because it can take a minute.
 */
async function firstChecks(userId: string, claims: readonly Draft[], instrument: Row['instrument'], options: CheckOptions): Promise<{ checks: NewCheck[]; reading: boolean }> {
  const written = claims.filter((c) => c.kind === 'TEXT');
  const [byCode, blocked] = await Promise.all([checkByCode(claims as Row['claims'], toInstrumentRef(instrument), options.deps ?? defaultDeps()), written.length ? readingBlocked(userId, options) : null]);
  const reading = written.length > 0 && blocked === null;
  return { checks: [...byCode, ...(blocked !== null ? written.map((c) => unread(c as Row['claims'][number], blocked)) : [])], reading };
}
const settle = (claims: readonly Draft[], checks: readonly NewCheck[]): Draft[] => claims.map((c) => { const k = checks.find((x) => x.claimId === c.id); return k ? { ...c, status: nextClaimStatus(c.status, k.result) } : c; });

export async function listTheses(userId: string, { includeArchived = false }: { includeArchived?: boolean } = {}): Promise<ThesisView[]> {
  const rows = await db.thesis.findMany({ where: { userId, ...(includeArchived ? {} : { status: { not: 'ARCHIVED' } }) }, include, relationLoadStrategy: 'join', orderBy: { updatedAt: 'desc' }, take: 200 });
  return rows.map(toView);
}
export const getThesis = async (userId: string, id: string): Promise<ThesisView> => toView(await ownRow(userId, id));

export async function createThesis(userId: string, input: ThesisInput, options: CheckOptions = {}): Promise<ThesisView> {
  const [instrument, { plan }] = await Promise.all([db.instrument.findUnique({ where: { id: input.instrumentId } }), currentPlan(db, userId)]);
  if (!instrument) throw new AppError('NOT_FOUND', 'We could not find that company.');
  assertApplies(input.claims, instrument.entityType);
  const drafts = input.claims.map((c): Draft => ({ id: randomUUID(), status: 'UNCHECKED', ...claimData(c) }));
  const { checks, reading } = await firstChecks(userId, drafts, instrument, options);
  const claims = settle(drafts, checks);
  const id = randomUUID();
  const now = new Date();
  const status = rollUp(claims.map((c) => c.status));
  // A reason that AI is about to read will be checked, so it takes a place even though it has no result yet.
  const thesis = await withPlace(userId, plan.thesisLimit, reading && status === 'DRAFT' ? 'INTACT' : status, null, async (tx) => {
    const row = await tx.thesis.create({ data: { id, userId, instrumentId: input.instrumentId, title: input.title, summary: input.summary, status, lastCheckedAt: checks.length ? now : null } });
    await tx.thesisClaim.createMany({ data: claims.map((c, i) => ({ ...c, thesisId: id, ordinal: i + 1 }) as Prisma.ThesisClaimCreateManyInput) });
    if (checks.length) await tx.thesisCheck.createMany({ data: checks.map((k) => ({ ...toCheckRow(k, 'created'), checkedAt: now })) });
    return row;
  });
  if (reading) { await checkThesis(await ownRow(userId, id), 'created', { ...options, notifyUser: false }); return getThesis(userId, id); }
  return toView({ ...thesis, instrument, claims: claims.map((c, i) => ({ ...c, thesisId: id, ordinal: i + 1, createdAt: now, checks: checks.filter((k) => k.claimId === c.id).map((k) => ({ id: '', ...toCheckRow(k, 'created'), checkedAt: now })) })) } as unknown as Row);
}

type Old = Row['claims'][number];
interface Match { data: ReturnType<typeof claimData>; old: Old | null; /** Same measure and same kind of period, but another limit or sentence. */ changed: boolean }
/**
 * Finds the saved reason each new one continues. A reason is what it measures, so it keeps its id and past checks when
 * only its limit or its sentence changes. Exact matches are taken first, so a changed reason never takes another's history.
 */
function matchClaims(claims: readonly ClaimInput[], saved: readonly Old[]): { matches: Match[]; gone: Old[] } {
  const free = [...saved];
  const take = (fits: (o: Old) => boolean) => { const at = free.findIndex(fits); return at < 0 ? null : free.splice(at, 1)[0]; };
  const matches = claims.map((c): Match => { const data = claimData(c); const key = claimKey(data); return { data, old: take((o) => claimKey(o) === key), changed: false }; });
  for (const sameDirection of [true, false]) {
    for (const m of matches) {
      if (m.old || m.data.kind !== 'METRIC') continue;
      m.old = take((o) => o.kind === 'METRIC' && o.metricKey === m.data.metricKey && o.periodType === m.data.periodType && (!sameDirection || o.operator === m.data.operator));
      m.changed = m.old !== null;
    }
  }
  return { matches, gone: free };
}

/** The thesis was edited or checked between reading it and saving. What was worked out no longer fits it. */
class Moved extends Error {}
const TRIES = 4;
/** Works the edit out again when something else changed the thesis meanwhile, so a repeated or crossing edit lands on what is there now. */
export async function updateThesis(userId: string, id: string, update: ThesisUpdate, options: CheckOptions = {}): Promise<ThesisView> {
  for (let left = TRIES; ; left -= 1) {
    try { return await tryUpdate(userId, id, update, options); } catch (e) {
      if (!(e instanceof Moved)) throw e;
      if (left <= 1) throw new AppError('CONFLICT', 'This thesis was being changed at the same time. Try again.');
    }
  }
}

/** Claims that did not change keep their id and history. So does one with a new limit; its status then comes from the new check alone. */
async function tryUpdate(userId: string, id: string, update: ThesisUpdate, options: CheckOptions): Promise<ThesisView> {
  // Only the status changes, so nothing has to be read first.
  if (update.archived && Object.keys(update).length === 1) {
    const { count } = await db.thesis.updateMany({ where: { id, userId }, data: { status: 'ARCHIVED' } });
    if (!count) throw missing();
    return getThesis(userId, id);
  }
  const [row, { plan }] = await Promise.all([ownRow(userId, id), currentPlan(db, userId)]);
  if (update.claims) assertApplies(update.claims, row.instrument.entityType);
  const archived = update.archived ?? row.status === 'ARCHIVED';
  const recheck = !archived && (update.claims !== undefined || row.status === 'ARCHIVED');

  const kept = (c: Row['claims'][number]): Draft => ({ id: c.id, status: c.status as ClaimStatus, ...claimData({ kind: c.kind, text: c.text, metricKey: c.metricKey, operator: c.operator, threshold: c.threshold, periodType: c.periodType } as ClaimInput) });
  const { matches, gone } = update.claims ? matchClaims(update.claims, row.claims) : { matches: null, gone: [] };
  const changed = (matches ?? []).filter((m) => m.changed);
  // UNCHECKED: what an old limit found says nothing about the new one, even when there is no figure to check it with.
  const drafts = matches ? matches.map(({ data, old, changed: isNew }): Draft => (old && !isNew ? kept(old) : { id: old?.id ?? randomUUID(), status: 'UNCHECKED', ...data })) : row.claims.map(kept);
  const { checks, reading } = recheck ? await firstChecks(userId, drafts, row.instrument, options) : { checks: [], reading: false };
  const claims = settle(drafts, checks);
  const status: Status = archived ? 'ARCHIVED' : rollUp(claims.map((c) => c.status));
  // The person is looking at the result, so it is not put in the inbox as well. The next change by a filing is.
  // Two edits can share a millisecond. The key also says which limits moved, so the timeline can tell.
  const trigger = [`manual:${Date.now()}:${randomUUID().slice(0, 8)}`, ...changed.flatMap(({ old, data }) => limitNote(old!, data) ?? [])].join(';');

  const apply = async (tx: Tx) => {
    // Every edit and every new check touches this row, so one look tells whether the thesis is still the one that was read.
    const [now] = await tx.$queryRaw<{ status: Status; updatedAt: Date }[]>`SELECT status::text AS status, updated_at AS "updatedAt" FROM theses WHERE id = ${id} FOR UPDATE`;
    if (!now) throw missing();
    if (now.status !== row.status || now.updatedAt.getTime() !== row.updatedAt.getTime()) throw new Moved();
    const checkedAt = new Date();
    if (update.claims) {
      const old = new Set(row.claims.map((c) => c.id));
      if (gone.length) await tx.thesisClaim.deleteMany({ where: { thesisId: id, id: { in: gone.map((o) => o.id) } } });
      for (const { old, data } of changed) await tx.thesisClaim.update({ where: { id: old!.id }, data: { text: data.text, operator: data.operator, threshold: data.threshold } });
      const order = claims.flatMap((c, i) => (old.has(c.id) && row.claims.find((o) => o.id === c.id)!.ordinal !== i + 1 ? [[c.id, i + 1] as const] : []));
      if (order.length) {
        const rows = Prisma.join(order.map(([c, n]) => Prisma.sql`(${c}::text, ${n}::int)`));
        // Two passes, because (thesis, ordinal) is unique and a reorder would collide.
        for (const sign of [-1, 1]) await tx.$executeRaw`UPDATE thesis_claims AS c SET ordinal = v.n * ${sign}::int FROM (VALUES ${rows}) AS v (id, n) WHERE c.id = v.id`;
      }
      const added = claims.flatMap((c, i) => (old.has(c.id) ? [] : [{ ...c, thesisId: id, ordinal: i + 1 } as Prisma.ThesisClaimCreateManyInput]));
      if (added.length) await tx.thesisClaim.createMany({ data: added });
    }
    await setClaimStatuses(tx, new Map(claims.filter((c) => row.claims.some((o) => o.id === c.id && o.status !== c.status)).map((c) => [c.id, c.status])));
    if (checks.length) await tx.thesisCheck.createMany({ data: checks.map((k) => ({ ...toCheckRow(k, trigger), checkedAt })) });
    await tx.thesis.update({ where: { id }, data: { title: update.title, summary: update.summary, status, ...(checks.length ? { lastCheckedAt: checkedAt } : {}) }, select: { id: true } });
  };
  // Starting to be checked takes a place, whether the thesis was archived or had nothing to check until now.
  const starts = (NOT_COUNTED.includes(row.status) && (!NOT_COUNTED.includes(status) || reading)) || (row.status === 'ARCHIVED' && status === 'DRAFT');
  await (starts ? withPlace(userId, plan.thesisLimit, reading && status === 'DRAFT' ? 'INTACT' : status, id, apply) : db.$transaction(apply, { maxWait: 10_000, timeout: 20_000 }));
  if (reading) await checkThesis(await ownRow(userId, id), trigger, { ...options, notifyUser: false });
  return getThesis(userId, id);
}

export async function deleteThesis(userId: string, id: string): Promise<void> {
  const { count } = await db.thesis.deleteMany({ where: { id, userId } });
  if (!count) throw missing();
  await forgetUnfollowed(userId);
}

export async function recheckOne(userId: string, id: string, options: CheckOptions = {}): Promise<ThesisView> {
  const row = await ownRow(userId, id);
  if (row.status === 'ARCHIVED') throw new AppError('CONFLICT', 'Restore this thesis before checking it.');
  // The user is looking at the result, so there is no need to notify them as well.
  await checkThesis(row, `manual:${Date.now()}`, { ...options, deps: options.deps ?? defaultDeps(), notifyUser: false });
  return getThesis(userId, id);
}
