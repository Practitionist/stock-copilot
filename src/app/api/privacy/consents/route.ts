import { route } from '@/server/lib/route';
import { setConsents } from '@/server/privacy';
import { consentChangeSchema } from '@/server/privacy/schema';

export const POST = route({ access: 'session', body: consentChangeSchema, limit: { max: 20, windowSec: 600 } }, async ({ user, body }) => ({ consents: await setConsents(user.id, 'changes' in body ? body.changes : [body]) }));
