import { copySharedSchema } from '@/contracts';
import { copyShared } from '@/server/boards/share';
import { route } from '@/server/lib/route';

/** Copies a shared board into the account of the person who opened it. The token is in the body, so it is not in request logs. */
export const POST = route({ access: 'session', body: copySharedSchema, limit: { max: 20, windowSec: 3600 } }, async ({ user, body }) => Response.json(await copyShared(user.id, body.token), { status: 201, headers: { 'cache-control': 'private, no-store' } }));
