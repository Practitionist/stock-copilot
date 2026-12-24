import { savePack } from '@/server/admin';
import { packSchema } from '@/server/admin/schemas';
import { route } from '@/server/lib/route';

export const PUT = route({ access: ['business_admin'], body: packSchema }, ({ user, body, params }) => savePack(user.id, params.id, body));
