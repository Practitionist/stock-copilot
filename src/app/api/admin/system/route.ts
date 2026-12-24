import { getSystemHealth } from '@/server/admin';
import { route } from '@/server/lib/route';

export const GET = route({ access: ['staff_engineer'] }, () => getSystemHealth());
