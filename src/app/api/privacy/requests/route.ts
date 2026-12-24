import { privacyRequestSchema } from '@/contracts';
import { route } from '@/server/lib/route';
import { createPrivacyRequest } from '@/server/privacy';

export const POST = route({ access: 'session', body: privacyRequestSchema, limit: { max: 5, windowSec: 3600 } }, async ({ user, body }) => ({ request: await createPrivacyRequest(user.id, body) }));
