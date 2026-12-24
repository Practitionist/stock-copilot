import { route } from '@/server/lib/route';
import { recheckOne } from '@/server/thesis';
export const maxDuration = 120;
export const POST = route<never, 'session', { id: string }>({ access: 'session', limit: { max: 20, windowSec: 3600 } }, ({ user, params }) => recheckOne(user.id, params.id));
