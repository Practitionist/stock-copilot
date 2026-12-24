import { route } from '@/server/lib/route';
import { getPrivacyOverview } from '@/server/privacy';

export const GET = route({ access: 'session' }, ({ user }) => getPrivacyOverview(user.id));
