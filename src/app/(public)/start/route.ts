import { NextResponse } from 'next/server';
import { tidyQuestion, WAITING_COOKIE, waitingCookie } from '@/features/landing/waiting-question';
import { getVisitor } from '@/server/auth/session';
import { isSameOrigin } from '@/server/lib/route';

/** Where a question goes when the person may have to sign up first. A plain form posts here, so it works before any script has loaded. */
export async function POST(request: Request) {
  const { user, unsure } = await getVisitor(request.headers);
  const headers = { location: user || unsure ? '/ask' : '/signup', 'cache-control': 'private, no-store' };
  const response = new NextResponse(null, { status: 303, headers });
  // Another site could otherwise put its own words into someone's question box.
  const question = isSameOrigin(request) ? tidyQuestion((await request.formData().catch(() => null))?.get('q')) : null;
  const secure = (request.headers.get('x-forwarded-proto') ?? new URL(request.url).protocol).startsWith('https');
  if (question) response.cookies.set(WAITING_COOKIE, question, waitingCookie(secure));
  return response;
}
/** Only reached by hand. */
export const GET = () => new NextResponse(null, { status: 303, headers: { location: '/' } });
