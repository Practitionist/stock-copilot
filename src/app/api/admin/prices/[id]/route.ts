import { updatePrice } from '@/server/admin';
import { priceSchema } from '@/server/admin/schemas';
import { route } from '@/server/lib/route';

export const PATCH = route({ access: ['business_admin'], body: priceSchema }, ({ user, body, params }) => updatePrice(user.id, params.id, body));
