import { route } from '@/server/lib/route';
import { rememberShown, seenSchema } from '@/server/whats-new';

/** Sent by the page once it is on screen. A page that is only prepared in advance, or never arrives, does not count as a look. */
export const POST = route({ access: 'session', body: seenSchema, limit: { max: 60, windowSec: 600 } }, async ({ user, body }) => { await rememberShown(user.id, body.companies); return { kept: true }; });
