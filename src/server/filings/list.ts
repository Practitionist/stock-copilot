import 'server-only';
import type { FilingSummary } from '@/contracts';
import type { Filing, Prisma } from '@/generated/prisma/client';
import { db } from '@/server/db';
import { visibleLicences } from '@/server/policy';

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
export const toFilingSummary = (f: Filing): FilingSummary => ({ id: f.id, type: f.type, form: f.form, title: f.title, periodEnd: day(f.periodEnd), filedAt: day(f.filedAt), sourceUrl: f.sourceUrl, status: f.status, isUpload: f.ownerUserId !== null, ...(f.ownerUserId && !f.instrumentId && f.companyName ? { companyName: f.companyName } : {}) });

/** The one visibility rule for documents: shared ones we are licensed to show, plus the viewer's own uploads. */
export function visibleFiling(viewerId: string | null): Prisma.FilingWhereInput {
  return { OR: [{ ownerUserId: null, licence: { in: visibleLicences() } }, ...(viewerId ? [{ ownerUserId: viewerId }] : [])] };
}

export async function listFilings(instrumentId: string, viewerId: string | null): Promise<FilingSummary[]> {
  const rows = await db.filing.findMany({ where: { AND: [{ instrumentId }, visibleFiling(viewerId)] }, orderBy: [{ filedAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }], take: 200 });
  return rows.map(toFilingSummary);
}
export async function listUploads(userId: string): Promise<(FilingSummary & { instrumentId: string | null; error: string | null; hasFile: boolean })[]> {
  const rows = await db.filing.findMany({ where: { ownerUserId: userId }, orderBy: { createdAt: 'desc' }, take: 200 });
  return rows.map((f) => ({ ...toFilingSummary(f), instrumentId: f.instrumentId, error: f.error, hasFile: f.storageKey !== null }));
}
