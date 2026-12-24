import { updatePlan } from '@/server/admin';
import { planSchema } from '@/server/admin/schemas';
import { route } from '@/server/lib/route';

export const PATCH = route({ access: ['business_admin'], body: planSchema }, ({ user, body, params }) => updatePlan(user.id, params.id, body));
