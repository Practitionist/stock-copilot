import { cancelOwnRun } from '@/server/ai';
import { route } from '@/server/lib/route';
/** The same as DELETE /api/runs/[id], for callers that can only POST. */
export const POST = route<never, 'session', { id: string }>({ access: 'session' }, ({ user, params }) => cancelOwnRun(user.id, params.id));
