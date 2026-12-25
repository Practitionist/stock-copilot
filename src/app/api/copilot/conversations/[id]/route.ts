import { deleteConversation, getConversation } from '@/server/ai';
import { route } from '@/server/lib/route';
export const GET = route<never, 'session', { id: string }>({ access: 'session', limit: { max: 300, windowSec: 3600 } }, ({ user, params }) => getConversation(user.id, params.id));
export const DELETE = route<never, 'session', { id: string }>({ access: 'session' }, async ({ user, params }) => { await deleteConversation(user.id, params.id); return new Response(null, { status: 204 }); });
