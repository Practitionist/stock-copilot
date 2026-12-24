import { route } from '@/server/lib/route';
import { deleteThesis, getThesis, thesisUpdateSchema, updateThesis } from '@/server/thesis';

export const maxDuration = 120;
type Params = { id: string };
export const GET = route<never, 'session', Params>({ access: 'session' }, ({ user, params }) => getThesis(user.id, params.id));
export const PATCH = route<typeof thesisUpdateSchema, 'session', Params>({ access: 'session', body: thesisUpdateSchema, limit: { max: 30, windowSec: 3600 } }, ({ user, params, body }) => updateThesis(user.id, params.id, body));
export const DELETE = route<never, 'session', Params>({ access: 'session' }, async ({ user, params }) => { await deleteThesis(user.id, params.id); return new Response(null, { status: 204 }); });
