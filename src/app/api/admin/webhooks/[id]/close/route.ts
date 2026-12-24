import { closeWebhook } from '@/server/admin';
import { reasonSchema } from '@/server/admin/schemas';
import { route } from '@/server/lib/route';

export const POST = route({ access: ['staff_engineer'], body: reasonSchema }, ({ user, body, params }) => closeWebhook(user.id, params.id, body.reason));
