import { checkoutRequestSchema } from '@/contracts';
import { billingService } from '@/server/billing';
import { route } from '@/server/lib/route';

export const POST = route({ access: 'session', body: checkoutRequestSchema, limit: { max: 10, windowSec: 600 } }, ({ user, body }) => billingService.createCheckout(user.id, body));
