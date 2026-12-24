import { stepBoardSchema } from '@/contracts';
import { stepBoard } from '@/server/boards';
import { route } from '@/server/lib/route';
export const POST = route<typeof stepBoardSchema, 'session', { id: string }>({ access: 'session', body: stepBoardSchema, limit: { max: 120, windowSec: 60 } }, ({ user, params, body }) => stepBoard(user.id, params.id, 'redo', body.expectedVersion));
