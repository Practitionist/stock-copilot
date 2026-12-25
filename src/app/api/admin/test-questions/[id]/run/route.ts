import { route } from '@/server/lib/route';
import { runTestQuestion } from '@/server/test-questions';

/** One question per request, so running them all never meets the time limit of one. */
export const maxDuration = 120;
export const POST = route<never, readonly ['business_admin'], { id: string }>({ access: ['business_admin'], limit: { max: 200, windowSec: 3600 } }, ({ user, params }) => runTestQuestion(user.id, params.id));
