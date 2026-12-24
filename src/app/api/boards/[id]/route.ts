import { renameBoardSchema } from '@/contracts';
import { getBoard, removeBoard, renameBoard } from '@/server/boards';
import { route } from '@/server/lib/route';

type Params = { id: string };
export const GET = route<never, 'session', Params>({ access: 'session' }, ({ user, params }) => getBoard(user.id, params.id));
export const PATCH = route<typeof renameBoardSchema, 'session', Params>({ access: 'session', body: renameBoardSchema, limit: { max: 60, windowSec: 600 } }, ({ user, params, body }) => renameBoard(user.id, params.id, body.title));
/** The conversation stays. */
export const DELETE = route<never, 'session', Params>({ access: 'session' }, async ({ user, params }) => { await removeBoard(user.id, params.id); return new Response(null, { status: 204 }); });
