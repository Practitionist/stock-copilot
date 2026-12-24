import { cancelOwnRun, getOwnRun } from '@/server/ai';
import { route } from '@/server/lib/route';
/** Lets a screen pick an answer up again after a lost connection. */
export const GET = route<never, 'session', { id: string }>({ access: 'session' }, ({ user, params }) => getOwnRun(user.id, params.id));
/** Stops a run that is still going. It is not charged. */
export const DELETE = route<never, 'session', { id: string }>({ access: 'session' }, ({ user, params }) => cancelOwnRun(user.id, params.id));
