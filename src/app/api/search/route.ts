import { z } from 'zod';
import { AppError } from '@/server/lib/errors';
import { route } from '@/server/lib/route';
import { marketService } from '@/server/market';

const querySchema = z.object({ q: z.string().trim().min(1).max(80), country: z.enum(['IN', 'US']).optional(), limit: z.coerce.number().int().min(1).max(25).default(10) });

/** GET /api/search?q=tcs&country=IN */
export const GET = route({ access: 'public', limit: { max: 120, windowSec: 60 } }, async ({ req }) => {
  const parsed = querySchema.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!parsed.success) throw new AppError('INVALID_INPUT', 'Type a company name or symbol to search.');
  const { q, country, limit } = parsed.data;
  return { results: await marketService.searchInstruments(q, { country, limit }) };
});
