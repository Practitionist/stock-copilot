import { route } from '@/server/lib/route';
import { testVersion } from '@/server/lenses';
export const maxDuration = 120;
export const POST = route<never, readonly ['business_admin'], { id: string; versionId: string }>({ access: ['business_admin'], limit: { max: 20, windowSec: 3600 } }, ({ user, params }) => testVersion(user.id, params.id, params.versionId));
