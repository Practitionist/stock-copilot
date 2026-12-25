import { z } from 'zod';
import { compareFilings } from '@/server/ai';
import { route } from '@/server/lib/route';

export const maxDuration = 60;
const body = z.object({ olderFilingId: z.string().max(64), newerFilingId: z.string().max(64), explain: z.boolean().default(false) });
/** Reads the whole text of two reports each time. */
export const POST = route({ access: 'session', body, limit: { max: 20, windowSec: 3600 } }, ({ body, user, req }) => compareFilings({ userId: user.id, ...body, signal: req.signal }));
