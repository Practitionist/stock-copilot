import { retryWebhook } from '@/server/admin';
import { route } from '@/server/lib/route';

export const POST = route({ access: ['staff_engineer'] }, ({ user, params }) => retryWebhook(user.id, params.id));
