import { BRAND } from '@/lib/brand';
import { route } from '@/server/lib/route';
import { exportUserData } from '@/server/privacy';

export const GET = route({ access: 'session', limit: { max: 5, windowSec: 3600 } }, async ({ user }) =>
  new Response(JSON.stringify(await exportUserData(user.id), null, 2), {
    headers: { 'content-type': 'application/json; charset=utf-8', 'content-disposition': `attachment; filename="${BRAND.name.toLowerCase().replaceAll(' ', '-')}-my-data.json"`, 'cache-control': 'private, no-store' },
  }));
