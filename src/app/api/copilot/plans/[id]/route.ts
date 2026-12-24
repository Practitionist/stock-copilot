import { dismissPlan } from '@/server/ai';
import { route } from '@/server/lib/route';
/** Puts a waiting plan aside. Approving one is POST /api/copilot with `plan`, because the report then streams like any answer. */
export const DELETE = route<never, 'session', { id: string }>({ access: 'session' }, ({ user, params }) => dismissPlan(user.id, params.id));
