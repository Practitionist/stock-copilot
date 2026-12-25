import { readUpload, readUploadPart } from '@/server/filings';
import { route } from '@/server/lib/route';

const PRIVATE = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'accept-ranges': 'bytes' };
/** Sends the person's own original file back to them, or the part they ask for. The page viewer asks for small parts, so the limit is high; how much is sent has its own. */
export const GET = route<never, 'session', { id: string }>({ access: 'session', limit: { max: 1200, windowSec: 3600 } }, async ({ req, user, params }) => {
  const part = /^bytes=(\d{1,12})-(\d{1,12})$/.exec(req.headers.get('range') ?? '');
  if (part) {
    const from = Number(part[1]), found = await readUploadPart(user.id, params.id, from, Number(part[2]));
    if (!found) return new Response(null, { status: 416, headers: PRIVATE });
    return new Response(Buffer.from(found.bytes), { status: 206, headers: { ...PRIVATE, 'content-type': 'application/pdf', 'content-range': `bytes ${from}-${from + found.bytes.byteLength - 1}/${found.size}` } });
  }
  const { title, bytes } = await readUpload(user.id, params.id);
  const name = `${title.replace(/\.pdf$/i, '')}.pdf`;
  // As a stream: a function may not answer with more than 4.5 MB in one piece.
  return new Response(new Blob([Buffer.from(bytes)]).stream(), { headers: {
    ...PRIVATE, 'content-type': 'application/pdf', 'content-length': String(bytes.byteLength),
    // Shown in the browser's own PDF viewer when the person opens a page, else saved.
    'content-disposition': `${new URL(req.url).searchParams.get('show') === '1' ? 'inline' : 'attachment'}; filename="document.pdf"; filename*=UTF-8''${encodeURIComponent(name)}`,
  } });
});
