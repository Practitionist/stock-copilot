import { BRAND } from '@/lib/brand';
import { db } from '@/server/db';
import { spendTransfer } from '@/server/lib/rate-limit';
import { route } from '@/server/lib/route';
import { exportUserData } from '@/server/privacy';

/** Holds the text of every upload, so it counts towards what one person may have sent in an hour. */
export const GET = route({ access: 'session', limit: { max: 2, windowSec: 3600 } }, async ({ user }) => {
  const [{ bytes }] = await db.$queryRaw<{ bytes: number }[]>`SELECT coalesce(sum(octet_length(c.text)), 0)::float8 AS bytes FROM document_chunks c JOIN filings f ON f.id = c.filing_id WHERE f.owner_user_id = ${user.id}`;
  await spendTransfer(user.id, bytes);
  return new Response(JSON.stringify(await exportUserData(user.id), null, 2), {
    headers: { 'content-type': 'application/json; charset=utf-8', 'content-disposition': `attachment; filename="${BRAND.name.toLowerCase().replaceAll(' ', '-')}-my-data.json"`, 'cache-control': 'private, no-store' },
  });
});
