import { billingService } from '@/server/billing';
import { route } from '@/server/lib/route';

export const GET = route({ access: 'session' }, ({ user }) => billingService.getAllowance(user.id));
