import { route } from '@/server/lib/route';
import { eraseAccount } from '@/server/privacy';
import { eraseBodySchema } from '@/server/privacy/schema';

export const POST = route({ access: 'session', body: eraseBodySchema, limit: { max: 5, windowSec: 900 } }, async ({ identity, body }) => {
  const report = await eraseAccount(identity, body.password);
  const headers = new Headers({ 'cache-control': 'no-store' });
  // The session row is gone; this only tidies the browser.
  for (const prefix of ['', '__Secure-']) headers.append('set-cookie', `${prefix}better-auth.session_token=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${prefix ? '; Secure' : ''}`);
  return Response.json(report, { headers });
});
