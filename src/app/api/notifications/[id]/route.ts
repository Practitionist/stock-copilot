import { route } from '@/server/lib/route';
import { markRead } from '@/server/notifications';
export const PATCH = route<never, 'session', { id: string }>({ access: 'session' }, ({ user, params }) => markRead(user.id, params.id));
