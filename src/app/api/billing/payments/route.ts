import { listPayments } from '@/server/billing';
import { route } from '@/server/lib/route';

/** Poll this after checkout: a payment counts only once the webhook has marked it CAPTURED. */
export const GET = route({ access: 'session' }, async ({ user }) => ({ payments: await listPayments(user.id) }));
