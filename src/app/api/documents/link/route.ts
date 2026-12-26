import { documentLinkSchema } from '@/contracts';
import { addFromLink, getDocument } from '@/server/filings';
import { route } from '@/server/lib/route';

export const maxDuration = 300;

/** Reads the PDF behind a link. Asking twice gives the same document without fetching it again. */
export const POST = route({ access: 'session', body: documentLinkSchema, limit: { max: 20, windowSec: 3600 } }, async ({ user, body }) => {
  const { id } = await addFromLink({ userId: user.id, url: body.url, instrumentId: body.instrumentId || null });
  return Response.json({ document: await getDocument(user.id, id) }, { status: 201, headers: { 'cache-control': 'private, no-store' } });
});
