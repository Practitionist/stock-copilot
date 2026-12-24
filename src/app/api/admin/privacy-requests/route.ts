import { listOpenPrivacyRequests } from '@/server/admin';
import { route } from '@/server/lib/route';

export const GET = route({ access: ['business_admin'] }, () => listOpenPrivacyRequests());
