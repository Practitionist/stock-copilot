import 'server-only';
import { emailEnabled } from '@/server/email';
import { accountLimits, getAuth, startedLimits } from './auth';
import { isEmailPath } from './rules';

const refuse = (status: number, code: string, message: string) =>
  Response.json({ code, message, error: { code, message } }, { status, headers: { 'cache-control': 'no-store' } });

export async function handleAuth(request: Request): Promise<Response> {
  const path = new URL(request.url).pathname.replace(/\/{2,}/g, '/').replace(/^\/api\/auth/, '').replace(/\/+$/, '');
  // Staff actions exist only under /api/admin, where each one is checked and audited.
  if (path === '/admin' || path.startsWith('/admin/')) return refuse(404, 'NOT_FOUND', 'Not found.');
  if (isEmailPath(path) && !emailEnabled()) {
    return refuse(503, 'NOT_CONFIGURED', 'We cannot send emails yet, so nothing was sent. To get back into your account, contact us through the grievance page. We will confirm it is you and set a temporary password.');
  }
  const limits = accountLimits(path, request.method === 'POST' ? await request.clone().json().catch(() => null) : null, request.headers);
  limits.catch(() => undefined); // the hook reports it; nobody may be waiting yet
  return startedLimits.run(limits, () => getAuth().handler(request));
}
