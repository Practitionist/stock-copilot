import { getSessionCookie } from 'better-auth/cookies';
import { NextResponse, type NextRequest } from 'next/server';
import { NO_DATABASE, withoutDatabase } from './lib/database-url';
import { PAGES_WITHOUT_DATA } from './lib/public-pages';
import { storageVars } from './lib/storage-settings';
import { contentSecurityPolicy } from './server/csp';

const PRIVATE = /^\/(?:welcome|home|ask|boards|theses|screener|compare|watchlists|portfolio|inbox|documents|billing|settings|admin)(?:\/|$)/;

const WITHOUT_DATA = new Set<string>(PAGES_WITHOUT_DATA);

/**
 * Two things for every page: the content security policy with a fresh nonce, which Next puts on its own scripts, and
 * a convenience: people with no session cookie go to sign-in before a private page renders. That proves nothing.
 * On a preview without a database, every page that needs one becomes a page that says so.
 * Pages call requireUser and API routes use route(), which check the session itself.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const closed = withoutDatabase() && !WITHOUT_DATA.has(pathname);
  // Answered here, not with the page: Vercel gives 200 when a form is sent to a rewritten page.
  if (closed && !['GET', 'HEAD'].includes(request.method)) return new NextResponse(`${NO_DATABASE}, so nothing was saved.`, { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
  if (!closed && PRIVATE.test(pathname) && !getSessionCookie(request)) {
    const login = new URL('/login', request.url);
    login.searchParams.set('callbackUrl', pathname + search);
    return NextResponse.redirect(login);
  }
  const nonce = btoa(crypto.randomUUID());
  const policy = contentSecurityPolicy({
    nonce, development: process.env.NODE_ENV === 'development', sentryDsn: process.env.NEXT_PUBLIC_SENTRY_DSN, storageUrl: storageVars(process.env).STORAGE_ENDPOINT,
    https: (request.headers.get('x-forwarded-proto') ?? request.nextUrl.protocol).startsWith('https'),
  });
  const headers = new Headers(request.headers);
  headers.set('x-nonce', nonce);
  headers.set('content-security-policy', policy);
  const response = closed ? NextResponse.rewrite(new URL('/not-connected', request.url), { status: 503, request: { headers } }) : NextResponse.next({ request: { headers } });
  response.headers.set('content-security-policy', policy);
  return response;
}

export const config = {
  // Everything a person can open. API answers have their own policy (next.config.ts); files and workflow callbacks need none.
  matcher: ['/((?!api/|_next/|\\.well-known/|.*\\.(?:ico|svg|png|jpg|webp|txt|xml|webmanifest|json|js|css|woff2)$).*)'],
};
