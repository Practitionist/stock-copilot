import 'server-only';
import type { Prisma } from '@/generated/prisma/client';
import { db, type Tx } from '@/server/db';
import { requestContext } from '@/server/lib/log';

export interface AuditInput { actorId: string; action: string; target: string; reason?: string; meta?: Prisma.InputJsonObject }

/** Pass the transaction of the change itself, so no change can exist without its record. */
export const audit = (tx: Tx, { actorId, action, target, reason, meta }: AuditInput) =>
  tx.auditLog.create({ data: { actorId, action, target, reason, meta: meta ?? {}, requestId: requestContext.getStore()?.requestId } });

/** Newest first. Actor ids are shown to staff; names and emails are not stored in the log. */
export async function listAudit(page: number, take = 50) {
  const [rows, total] = await Promise.all([db.auditLog.findMany({ orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (page - 1) * take, take }), db.auditLog.count()]);
  return { rows: rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })), total, page };
}
export const pageFrom = (req: Request) => Math.min(10_000, Math.max(1, Math.trunc(Number(new URL(req.url).searchParams.get('page'))) || 1));
