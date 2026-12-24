import 'server-only';
import { processEvent } from '@/server/billing';
import { db } from '@/server/db';
import { AppError } from '@/server/lib/errors';
import { audit } from './audit';

/** The attempt is recorded first, so it is on file even when processing fails again. */
export async function retryWebhook(actorId: string, eventId: string) {
  await db.$transaction((tx) => audit(tx, { actorId, action: 'webhook.retry', target: eventId }));
  return processEvent(eventId);
}
/** For an event a person has dealt with by hand, such as a partial refund. Changes no balance. */
export const closeWebhook = (actorId: string, eventId: string, reason: string) => db.$transaction(async (tx) => {
  const { count } = await tx.webhookEvent.updateMany({ where: { id: eventId, processedAt: null }, data: { processedAt: new Date() } });
  if (count === 0) throw new AppError('NOT_FOUND', 'No waiting event with that id.');
  await audit(tx, { actorId, action: 'webhook.close', target: eventId, reason });
  return { closed: true };
});
