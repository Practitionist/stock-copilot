import { z } from 'zod';
import { AppError } from '@/server/lib/errors';
import { route } from '@/server/lib/route';
import { listNotifications, markRead } from '@/server/notifications';

const query = z.object({ limit: z.coerce.number().int().min(1).max(100).default(50), before: z.string().max(64).optional(), unread: z.enum(['0', '1']).default('0') });
export const GET = route({ access: 'session' }, ({ user, req }) => {
  const q = query.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!q.success) throw new AppError('INVALID_INPUT', 'Some of the details are not valid.');
  return listNotifications(user.id, { limit: q.data.limit, before: q.data.before, unreadOnly: q.data.unread === '1' });
});
/** Marks everything as read. */
export const PATCH = route({ access: 'session' }, ({ user }) => markRead(user.id, null));
