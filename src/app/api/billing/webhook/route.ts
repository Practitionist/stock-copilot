import { receiveWebhook } from '@/server/billing';
import { route } from '@/server/lib/route';

/** Public on purpose: the signature over the raw body is the authentication. */
export const POST = route({ access: 'public' }, async ({ req }) => receiveWebhook(Buffer.from(await req.arrayBuffer()), req.headers));
