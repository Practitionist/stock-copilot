import { issueUploadUrl, uploadRequestSchema } from '@/server/filings';
import { route } from '@/server/lib/route';

/** Gives the browser a short-lived link to put one PDF at one address in private storage. */
export const POST = route({ access: 'session', body: uploadRequestSchema, limit: { max: 20, windowSec: 3600 } }, ({ user, body }) => issueUploadUrl(user.id, body.pathname));
