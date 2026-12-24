'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { isMetricKey, naturalScreenRequestSchema, screenQuerySchema, type ParsedScreen } from '@/contracts';
import { attempt } from '@/features/settings/action-result';
import { parseScreen } from '@/server/ai';
import { requireUser } from '@/server/auth/session';
import { conditionFigures } from '@/server/screener';
import { AppError } from '@/server/lib/errors';
import { rateLimit } from '@/server/lib/rate-limit';
import { lookSchema, type ConditionFigures } from './look';
import { deleteScreen, saveScreen } from './saved';

const invalid = () => new AppError('INVALID_INPUT', 'Some of the details are not valid.');

export async function parseScreenAction(text: string, market: unknown) {
  return attempt<ParsedScreen>(async () => {
    const user = await requireUser();
    const input = naturalScreenRequestSchema.safeParse({ text });
    if (!input.success) throw new AppError('INVALID_INPUT', 'Describe what you are looking for in 3 to 300 characters.');
    await rateLimit(`screen-parse:${user.id}`, { max: 30, windowSec: 600 });
    return parseScreen({ userId: user.id, text: input.data.text, market: z.enum(['IN', 'US', 'ALL']).catch('ALL').parse(market) });
  });
}

/** The figures of one more measure, asked for when it is picked. Typing a number then costs nothing. */
export async function conditionFiguresAction(metricKey: string) {
  return attempt<ConditionFigures>(async () => {
    const user = await requireUser();
    if (!isMetricKey(metricKey)) throw invalid();
    await rateLimit(`screen-counts:${user.id}`, { max: 120, windowSec: 600 });
    return conditionFigures([metricKey]);
  });
}

export async function saveScreenAction(name: string, query: unknown, look: unknown) {
  return attempt(async () => {
    const user = await requireUser();
    const parsed = z.object({ name: z.string().trim().min(1).max(60), query: screenQuerySchema, look: lookSchema }).safeParse({ name, query, look });
    if (!parsed.success) throw invalid();
    await saveScreen(user.id, parsed.data.name, parsed.data.query, parsed.data.look);
    revalidatePath('/screener');
    return undefined;
  });
}

export async function deleteScreenAction(id: string) {
  return attempt(async () => {
    const user = await requireUser();
    await deleteScreen(user.id, z.string().max(64).parse(id));
    revalidatePath('/screener');
    return undefined;
  });
}
