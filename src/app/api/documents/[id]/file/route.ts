import { readUpload } from '@/server/filings';
import { route } from '@/server/lib/route';

/** Sends the person's own original file back to them. */
export const GET = route<never, 'session', { id: string }>({ access: 'session', limit: { max: 60, windowSec: 3600 } }, async ({ user, params }) => {
  const { title, bytes } = await readUpload(user.id, params.id);
  const name = `${title.replace(/\.pdf$/i, '')}.pdf`;
  return new Response(Buffer.from(bytes), { headers: {
    'content-type': 'application/pdf', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff',
    'content-disposition': `attachment; filename="document.pdf"; filename*=UTF-8''${encodeURIComponent(name)}`,
  } });
});
