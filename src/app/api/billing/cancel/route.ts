import { cancelSubscription } from '@/server/billing';
import { route } from '@/server/lib/route';

export const POST = route({ access: 'session', limit: { max: 5, windowSec: 600 } }, ({ user }) => cancelSubscription(user.id));
