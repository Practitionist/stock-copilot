import { route } from '@/server/lib/route';
import { activateSchema, activateVersion } from '@/server/lenses';
/** Also used to roll back: activate an older version that passed. */
export const POST = route<typeof activateSchema, readonly ['business_admin'], { id: string; versionId: string }>({ access: ['business_admin'], body: activateSchema }, ({ user, params, body }) => activateVersion(user.id, params.id, params.versionId, body.reason));
