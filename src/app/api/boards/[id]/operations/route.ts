import { changeBoardSchema } from '@/contracts';
import { changeBoard } from '@/server/boards';
import { route } from '@/server/lib/route';
export const POST = route<typeof changeBoardSchema, 'session', { id: string }>({ access: 'session', body: changeBoardSchema, limit: { max: 120, windowSec: 60 } }, ({ user, params, body }) => changeBoard(user.id, params.id, body));
