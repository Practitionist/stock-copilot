import { route } from '@/server/lib/route';
import { activateSchema, deactivateLens } from '@/server/lenses';
export const POST = route<typeof activateSchema, readonly ['business_admin'], { id: string }>({ access: ['business_admin'], body: activateSchema }, ({ user, params, body }) => deactivateLens(user.id, params.id, body.reason));
