import { issueUploadToken, tokenRequestSchema } from '@/server/filings';
import { route } from '@/server/lib/route';

/** The `handleUploadUrl` for `upload()` from @vercel/blob/client. The token allows one PDF at one address. */
export const POST = route({ access: 'session', body: tokenRequestSchema, limit: { max: 20, windowSec: 3600 } }, ({ req, user, body }) => issueUploadToken(user.id, req, body));
