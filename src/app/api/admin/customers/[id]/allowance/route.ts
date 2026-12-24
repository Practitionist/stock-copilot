import { adjustAllowance } from '@/server/admin';
import { allowanceSchema } from '@/server/admin/schemas';
import { route } from '@/server/lib/route';

export const POST = route({ access: ['business_admin'], body: allowanceSchema }, async ({ user, body, params }) => ({ allowance: await adjustAllowance(user.id, params.id, body) }));
