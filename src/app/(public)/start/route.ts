import { redirect } from 'next/navigation';
import { startPath } from '@/features/landing/questions';
import { getVisitor } from '@/server/auth/session';

/** Where the question box of the front page sends people. It works as a plain form, before any script has loaded. */
export async function GET(request: Request) {
  const { user, unsure } = await getVisitor(request.headers);
  redirect(startPath(new URL(request.url).searchParams.get('q'), Boolean(user) || unsure));
}
