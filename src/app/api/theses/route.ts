import { thesisInputSchema } from '@/contracts';
import { route } from '@/server/lib/route';
import { createThesis, listTheses } from '@/server/thesis';

export const maxDuration = 120;
export const GET = route({ access: 'session' }, async ({ user, req }) => ({ theses: await listTheses(user.id, { includeArchived: new URL(req.url).searchParams.get('archived') === '1' }) }));
export const POST = route({ access: 'session', body: thesisInputSchema, limit: { max: 20, windowSec: 3600 } }, async ({ user, body }) => Response.json(await createThesis(user.id, body), { status: 201, headers: { 'cache-control': 'no-store' } }));
