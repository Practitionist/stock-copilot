import 'server-only';
import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import type { Role, SessionUser } from '@/contracts';
import { NO_DATABASE, withoutDatabase } from '@/lib/database-url';
import { getIdentity, type Identity } from '@/server/auth/session';
import { clientIp } from './client-ip';
import { AppError } from './errors';
import { log, requestContext } from './log';
import { rateLimit } from './rate-limit';

type Access = 'public' | 'session' | readonly Role[];
interface Options<B extends z.ZodType, A extends Access> { access: A; body?: B; limit?: { max: number; windowSec: number } }
interface Context<B, A extends Access, P> { req: Request; body: B; user: A extends 'public' ? SessionUser | null : SessionUser; params: P; requestId: string; /** The same sign-in with its age, for actions that ask for a recent one. */ identity: A extends 'public' ? Identity | null : Identity }

/** Every API route is built with this: auth, input validation, rate limit, same-origin check, typed errors. */
export function route<B extends z.ZodType, A extends Access, P extends Record<string, string> = Record<string, string>>(
  options: Options<B, A>, handler: (ctx: Context<z.infer<B>, A, P>) => Promise<Response | object>,
) {
  return async (req: Request, segment: { params: Promise<P> }): Promise<Response> => {
    const requestId = randomUUID();
    return requestContext.run({ requestId }, async () => {
      try {
        if (withoutDatabase()) throw new AppError('UNAVAILABLE', `${NO_DATABASE}, so this does not work here.`);
        if (!['GET', 'HEAD'].includes(req.method)) assertSameOrigin(req);
        const identity = await getIdentity(req.headers);
        const user = identity?.user ?? null;
        if (options.access !== 'public' && !user) throw new AppError('UNAUTHENTICATED', 'Please sign in to continue.');
        if (Array.isArray(options.access) && !options.access.includes(user!.role)) throw new AppError('FORBIDDEN', 'You do not have access to this.');
        if (options.limit) await rateLimit(`${routeKey(req, await segment.params)}:${user?.id ?? clientIp(req.headers)}`, options.limit);
        let body: unknown;
        if (options.body) {
          const parsed = options.body.safeParse(await req.json().catch(() => undefined));
          if (!parsed.success) throw new AppError('INVALID_INPUT', 'Some of the details are not valid.', parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
          body = parsed.data;
        }
        const result = await handler({ req, body: body as z.infer<B>, user: user as never, params: await segment.params, requestId, identity: identity as never });
        return result instanceof Response ? result : Response.json(result, { headers: { 'cache-control': 'private, no-store', 'x-request-id': requestId } });
      } catch (error) { return errorResponse(error, requestId); }
    });
  };
}
export function errorResponse(error: unknown, requestId: string): Response {
  const known = error instanceof AppError ? error : null;
  if (!known) log.error('route.unhandled', { message: error instanceof Error ? error.message.slice(0, 300) : 'unknown' });
  const code = known?.code ?? 'INTERNAL';
  return Response.json({ error: { code, message: known?.message ?? 'Something went wrong on our side. Please try again.', requestId, ...(known?.details ? { details: known.details } : {}) } }, { status: known?.status ?? 500, headers: { 'cache-control': 'no-store', 'x-request-id': requestId } });
}
/** Browsers name the page a form or a request came from. "null" is a page that hides where it is. */
export function isSameOrigin(req: Request): boolean {
  const origin = req.headers.get('origin');
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
  return !origin || !host || (URL.canParse(origin) && new URL(origin).host === host);
}
function assertSameOrigin(req: Request) {
  if (!isSameOrigin(req)) throw new AppError('FORBIDDEN', 'This request came from another site.');
}
/** The route pattern, not the raw path: /API/x, %61pi/x and different ids all share one limit. */
function routeKey(req: Request, params: Record<string, string>): string {
  const values = new Set(Object.values(params ?? {}).flat());
  let path = new URL(req.url).pathname;
  try { path = decodeURIComponent(path); } catch { /* keep the raw path */ }
  return path.split('/').map((part) => (values.has(part) ? '*' : part.toLowerCase())).join('/');
}
