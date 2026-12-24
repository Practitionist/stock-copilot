import { shareBoardSchema } from '@/contracts';
import { getShare, shareBoard, stopSharing } from '@/server/boards/share';
import { route } from '@/server/lib/route';

type Params = { id: string };
/** The link, if there is one, and what a link made now would show and leave out. */
export const GET = route<never, 'session', Params>({ access: 'session' }, ({ user, params }) => getShare(user.id, params.id));
/** Switches the link on, or moves it to the version on screen. The address is in the reply once and is never stored. */
export const POST = route<typeof shareBoardSchema, 'session', Params>({ access: 'session', body: shareBoardSchema, limit: { max: 30, windowSec: 3600 } }, ({ user, params, body }) => shareBoard(user.id, params.id, body));
export const DELETE = route<never, 'session', Params>({ access: 'session' }, async ({ user, params }) => { await stopSharing(user.id, params.id); return new Response(null, { status: 204 }); });
