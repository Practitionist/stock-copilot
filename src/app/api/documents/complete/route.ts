import { z } from 'zod';
import { completeClientUpload } from '@/server/filings';
import { route } from '@/server/lib/route';

export const maxDuration = 300;
const bodySchema = z.object({ pathname: z.string().min(1).max(300), title: z.string().trim().max(200).default(''), instrumentId: z.string().max(40).nullish() });

/** Call when the file has reached storage. Repeating it returns the same document. */
export const POST = route({ access: 'session', body: bodySchema, limit: { max: 40, windowSec: 3600 } }, async ({ user, body }) => {
  const document = await completeClientUpload({ userId: user.id, pathname: body.pathname, title: body.title, instrumentId: body.instrumentId || null });
  return Response.json({ document }, { status: 201, headers: { 'cache-control': 'private, no-store' } });
});
