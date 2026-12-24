import 'server-only';
import { db } from '@/server/db';
import { AppError } from '@/server/lib/errors';
import { audit } from './audit';
import { maskEmail } from './mask';

/** Corrections and grievances a person must answer, soonest due first. */
export async function listOpenPrivacyRequests() {
  const rows = await db.privacyRequest.findMany({ where: { type: { in: ['CORRECTION', 'GRIEVANCE'] }, status: { in: ['RECEIVED', 'IN_PROGRESS'] } }, include: { user: { select: { id: true, email: true } } }, orderBy: { dueAt: 'asc' }, take: 200 });
  return { requests: rows.map((r) => ({ id: r.id, type: r.type, status: r.status, details: r.details, dueAt: r.dueAt.toISOString(), overdue: r.dueAt < new Date(), userId: r.user?.id ?? null, email: r.user ? maskEmail(r.user.email) : null })) };
}
export const updatePrivacyRequest = (actorId: string, id: string, { status, note }: { status: 'IN_PROGRESS' | 'COMPLETED' | 'REJECTED'; note: string }) => db.$transaction(async (tx) => {
  const { count } = await tx.privacyRequest.updateMany({ where: { id, type: { in: ['CORRECTION', 'GRIEVANCE'] }, status: { in: ['RECEIVED', 'IN_PROGRESS'] } }, data: { status, outcome: { note }, completedAt: status === 'IN_PROGRESS' ? null : new Date() } });
  if (count === 0) throw new AppError('NOT_FOUND', 'No open request with that id.');
  await audit(tx, { actorId, action: 'privacy_request.update', target: id, meta: { status } });
  return { id, status };
});
