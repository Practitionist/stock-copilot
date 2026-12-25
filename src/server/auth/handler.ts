import 'server-only';
import { NO_DATABASE, withoutDatabase } from '@/lib/database-url';
import { waitText } from '@/lib/wait-text';
import { emailEnabled } from '@/server/email';
import { accountLimits, getAuth, startedLimits } from './auth';
import { isEmailPath } from './rules';

const refuse = (status: number, code: string, message: string, headers: Record<string, string> = {}) =>
  Response.json({ code, message, error: { code, message } }, { status, headers: { 'cache-control': 'no-store', ...headers } });

export async function handleAuth(request: Request): Promise<Response> {
  if (withoutDatabase()) return refuse(503, 'UNAVAILABLE', `${NO_DATABASE}, so nobody can sign in here.`);
  const path = new URL(request.url).pathname.replace(/\/{2,}/g, '/').replace(/^\/api\/auth/, '').replace(/\/+$/, '');
  // Staff actions exist only under /api/admin, where each one is checked and audited.
  if (path === '/admin' || path.startsWith('/admin/')) return refuse(404, 'NOT_FOUND', 'Not found.');
  if (isEmailPath(path) && !emailEnabled()) {
    return refuse(503, 'NOT_CONFIGURED', 'We cannot send emails yet, so nothing was sent. To get back into your account, contact us through the grievance page. We will confirm it is you and set a temporary password.');
  }
  const limits = accountLimits(path, request.method === 'POST' ? await request.clone().json().catch(() => null) : null, request.headers);
  limits.catch(() => undefined); // the hook reports it; nobody may be waiting yet
  const response = await startedLimits.run(limits, () => getAuth().handler(request));
  // The library's own limits say how long only in a header, which the forms never see.
  const seconds = response.status === 429 ? Number(response.headers.get('x-retry-after')) : 0;
  return seconds > 0 ? refuse(429, 'RATE_LIMITED', `Too many attempts. Please wait ${waitText(seconds)} and try again.`, { 'retry-after': String(seconds) }) : response;
}
