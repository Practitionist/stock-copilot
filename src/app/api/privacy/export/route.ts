import { BRAND } from '@/lib/brand';
import { db } from '@/server/db';
import { spendExport } from '@/server/lib/rate-limit';
import { route } from '@/server/lib/route';
import { exportUserData } from '@/server/privacy';
import { exportBytes } from '@/server/privacy/inventory';

/** Has a limit of its own, by number and by size, so that a person can always have their data, whatever they uploaded today. */
export const GET = route({ access: 'session', limit: { max: 5, windowSec: 3600 } }, async ({ user }) => {
  await spendExport(user.id, await exportBytes(db, { id: user.id }));
  return new Response(JSON.stringify(await exportUserData(user.id), null, 2), {
    headers: { 'content-type': 'application/json; charset=utf-8', 'content-disposition': `attachment; filename="${BRAND.name.toLowerCase().replaceAll(' ', '-')}-my-data.json"`, 'cache-control': 'private, no-store' },
  });
});
