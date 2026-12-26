import 'server-only';
import { z } from 'zod';
import type { LensVersion, Prisma } from '@/generated/prisma/client';
import { aiStatus } from '@/server/ai/config';
import { createAiSdkRuntime } from '@/server/ai/runtime/ai-sdk';
import type { AgentRuntime } from '@/server/ai/runtime/port';
import { db, type Tx } from '@/server/db';
import { AppError } from '@/server/lib/errors';
import { requestContext } from '@/server/lib/log';
import { SAMPLE_SLUG } from '@/server/samples/guides';
import { lintLens, LENS_LINT_VERSION, type LintFinding } from './lint';
import { runLiveLensTest, type LiveReport } from './live-test';

const slug = z.string().trim().min(2).max(64).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lower-case letters, numbers and dashes').refine((s) => !s.startsWith(SAMPLE_SLUG), `Short names that start with “${SAMPLE_SLUG}” are kept for our own samples`);
const body = z.string().trim().min(1).max(8000);
export const createLensSchema = z.object({ slug, title: z.string().trim().min(3).max(80), description: z.string().trim().min(3).max(240), body, note: z.string().trim().max(300).optional() });
export const newVersionSchema = z.object({ body, note: z.string().trim().max(300).optional() });
export const activateSchema = z.object({ reason: z.string().trim().min(3).max(300) });

export interface EvalReport { lintVersion: string; findings: LintFinding[]; live: LiveReport | null; liveNote: string | null; testedAt: string }
export interface LensVersionView { id: string; version: number; body: string; note: string | null; status: LensVersion['status']; evalReport: EvalReport | null; createdBy: string; createdAt: string; active: boolean }
export interface LensSummary { id: string; slug: string; title: string; description: string; activeVersion: number | null; latestVersion: number; latestStatus: LensVersion['status'] | null; updatedAt: string }
export interface LensDetail extends LensSummary { /** Test questions that use it. */ testQuestions: number; versions: LensVersionView[]; history: { action: string; actorId: string | null; reason: string | null; at: string }[] }

const audit = (tx: Tx, actorId: string, action: string, lensId: string, meta: Prisma.InputJsonObject, reason?: string) =>
  tx.auditLog.create({ data: { actorId, action, target: `lens:${lensId}`, reason, meta, requestId: requestContext.getStore()?.requestId } });
const missing = () => new AppError('NOT_FOUND', 'We could not find that guide.');
const isUniqueViolation = (e: unknown) => typeof e === 'object' && e !== null && 'code' in e && e.code === 'P2002';

/** What investors can pick in the copilot. */
export async function listActiveLenses(): Promise<{ slug: string; title: string; description: string }[]> {
  return db.lens.findMany({ where: { activeVersionId: { not: null } }, select: { slug: true, title: true, description: true }, orderBy: { title: 'asc' } });
}

type LensRow = Prisma.LensGetPayload<{ include: { versions: true } }>;
function summary(l: LensRow): LensSummary {
  const latest = [...l.versions].sort((a, b) => b.version - a.version)[0];
  return { id: l.id, slug: l.slug, title: l.title, description: l.description, activeVersion: l.versions.find((v) => v.id === l.activeVersionId)?.version ?? null, latestVersion: latest?.version ?? 0, latestStatus: latest?.status ?? null, updatedAt: l.updatedAt.toISOString() };
}
export async function listLensesForAdmin(): Promise<LensSummary[]> {
  return (await db.lens.findMany({ include: { versions: true }, orderBy: { title: 'asc' } })).map(summary);
}

export async function getLensForAdmin(id: string): Promise<LensDetail> {
  const l = await db.lens.findUnique({ where: { id }, include: { versions: { orderBy: { version: 'desc' } }, _count: { select: { tests: true } } } });
  if (!l) throw missing();
  const history = await db.auditLog.findMany({ where: { target: `lens:${id}` }, orderBy: { createdAt: 'desc' }, take: 50 });
  return {
    ...summary(l), testQuestions: l._count.tests,
    versions: l.versions.map((v) => ({ id: v.id, version: v.version, body: v.body, note: v.note, status: v.status, evalReport: v.evalReport as unknown as EvalReport | null, createdBy: v.createdBy, createdAt: v.createdAt.toISOString(), active: v.id === l.activeVersionId })),
    history: history.map((h) => ({ action: h.action, actorId: h.actorId, reason: h.reason, at: h.createdAt.toISOString() })),
  };
}

export async function createLens(actorId: string, input: z.infer<typeof createLensSchema>): Promise<LensDetail> {
  try {
    const id = await db.$transaction(async (tx) => {
      const lens = await tx.lens.create({ data: { slug: input.slug, title: input.title, description: input.description, versions: { create: { version: 1, body: input.body, note: input.note, createdBy: actorId } } } });
      await audit(tx, actorId, 'lens.created', lens.id, { version: 1 });
      return lens.id;
    });
    return getLensForAdmin(id);
  } catch (e) {
    if (isUniqueViolation(e)) throw new AppError('CONFLICT', 'A guide with this short name already exists.');
    throw e;
  }
}

/** A version's text never changes after it is saved. An edit is a new version, which starts as a draft. */
export async function addVersion(actorId: string, lensId: string, input: z.infer<typeof newVersionSchema>): Promise<LensDetail> {
  await db.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM lenses WHERE id = ${lensId} FOR UPDATE`;
    if (!locked.length) throw missing();
    const last = await tx.lensVersion.aggregate({ where: { lensId }, _max: { version: true } });
    const version = (last._max.version ?? 0) + 1;
    await tx.lensVersion.create({ data: { lensId, version, body: input.body, note: input.note, createdBy: actorId } });
    await tx.lens.update({ where: { id: lensId }, data: { updatedAt: new Date() } });
    await audit(tx, actorId, 'lens.version_added', lensId, { version });
  });
  return getLensForAdmin(lensId);
}

/** Lint always runs. Live questions run as well when an AI key is set; the report says which of the two happened. */
export async function testVersion(actorId: string, lensId: string, versionId: string, options: { runtime?: AgentRuntime; configured?: boolean } = {}): Promise<LensDetail> {
  const version = await db.lensVersion.findFirst({ where: { id: versionId, lensId }, include: { lens: true } });
  if (!version) throw missing();
  if (version.status === 'PASSED') throw new AppError('CONFLICT', 'This version has already passed.');
  // A test that died with its server may be started again after ten minutes.
  const claimed = await db.lensVersion.updateMany({ where: { id: versionId, OR: [{ status: { in: ['DRAFT', 'FAILED'] } }, { status: 'TESTING', lens: { updatedAt: { lt: new Date(Date.now() - 10 * 60_000) } } }] }, data: { status: 'TESTING' } });
  if (!claimed.count) throw new AppError('CONFLICT', 'This version is being checked right now.');
  await db.lens.update({ where: { id: lensId }, data: { updatedAt: new Date() } });

  let status: 'PASSED' | 'FAILED' | 'DRAFT' = 'DRAFT';
  const report: EvalReport = { lintVersion: LENS_LINT_VERSION, findings: lintLens(version.body, version.lens.title, version.lens.description), live: null, liveNote: null, testedAt: new Date().toISOString() };
  try {
    if (report.findings.length) status = 'FAILED';
    else if (!(options.configured ?? aiStatus().configured)) {
      status = 'PASSED';
      report.liveNote = 'Checked by rules only. AI is not set up, so no sample questions were asked.';
    } else {
      const live = await runLiveLensTest({ actorId, versionId, runtime: options.runtime ?? createAiSdkRuntime(), lens: { slug: version.lens.slug, version: version.version, title: version.lens.title, body: version.body } });
      if ('skipped' in live) report.liveNote = live.skipped;
      else { report.live = live; status = live.passed ? 'PASSED' : 'FAILED'; }
    }
  } finally {
    await db.$transaction(async (tx) => {
      await tx.lensVersion.update({ where: { id: versionId }, data: { status, evalReport: report as unknown as Prisma.InputJsonValue } });
      await audit(tx, actorId, 'lens.tested', lensId, { version: version.version, status, findings: report.findings.length, live: report.live !== null });
    });
  }
  return getLensForAdmin(lensId);
}

/** Going live and rolling back are the same step: point the lens at a version that passed. */
export async function activateVersion(actorId: string, lensId: string, versionId: string, reason: string): Promise<LensDetail> {
  await db.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<{ active: string | null }[]>`SELECT active_version_id AS active FROM lenses WHERE id = ${lensId} FOR UPDATE`;
    if (!locked.length) throw missing();
    const version = await tx.lensVersion.findFirst({ where: { id: versionId, lensId } });
    if (!version) throw missing();
    if (version.status !== 'PASSED') throw new AppError('CONFLICT', 'Only a version that passed its check can go live.');
    if (locked[0].active === versionId) throw new AppError('CONFLICT', 'This version is already live.');
    const previous = locked[0].active ? await tx.lensVersion.findUnique({ where: { id: locked[0].active }, select: { version: true } }) : null;
    await tx.lens.update({ where: { id: lensId }, data: { activeVersionId: versionId } });
    await audit(tx, actorId, previous && previous.version > version.version ? 'lens.rolled_back' : 'lens.activated', lensId, { from: previous?.version ?? null, to: version.version }, reason);
  });
  return getLensForAdmin(lensId);
}

export async function deactivateLens(actorId: string, lensId: string, reason: string): Promise<LensDetail> {
  await db.$transaction(async (tx) => {
    const { count } = await tx.lens.updateMany({ where: { id: lensId, activeVersionId: { not: null } }, data: { activeVersionId: null } });
    if (!count) throw new AppError('CONFLICT', 'This guide is not live.');
    await audit(tx, actorId, 'lens.deactivated', lensId, {}, reason);
  });
  return getLensForAdmin(lensId);
}

/** For good, with every version. A live guide is taken offline first, so nothing that customers can choose ever vanishes. Its test questions stay, without a guide. */
export async function deleteLens(actorId: string, lensId: string): Promise<{ deleted: true }> {
  await db.$transaction(async (tx) => {
    const [locked] = await tx.$queryRaw<{ active: string | null }[]>`SELECT active_version_id AS active FROM lenses WHERE id = ${lensId} FOR UPDATE`;
    if (!locked) throw missing();
    if (locked.active) throw new AppError('CONFLICT', 'This guide is live. Take it offline first.');
    const { title, slug, versions, updatedAt } = await tx.lens.findUniqueOrThrow({ where: { id: lensId }, include: { versions: { select: { status: true } } } });
    if (versions.some((v) => v.status === 'TESTING') && Date.now() - updatedAt.getTime() < 10 * 60_000) throw new AppError('CONFLICT', 'A version of this guide is being checked right now. Try again in a minute.');
    await tx.lens.delete({ where: { id: lensId } });
    await audit(tx, actorId, 'lens.deleted', lensId, { title, slug, versions: versions.length });
  });
  return { deleted: true };
}
