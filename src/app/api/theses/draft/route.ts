import { route } from '@/server/lib/route';
import { draftRequestSchema, draftThesis } from '@/server/thesis';

export const maxDuration = 60;
/** Returns a draft to review. Nothing is saved until the user posts it to /api/theses. */
export const POST = route({ access: 'session', body: draftRequestSchema, limit: { max: 15, windowSec: 3600 } }, ({ user, body, req }) => draftThesis({ userId: user.id, ...body, signal: req.signal }));
