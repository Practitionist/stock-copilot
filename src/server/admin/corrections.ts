import 'server-only';
import type { z } from 'zod';
import { db } from '@/server/db';
import { AppError } from '@/server/lib/errors';
import { audit } from './audit';
import type { correctionPatchSchema, correctionSchema } from './schemas';

const order = [{ occurredAt: 'desc' as const }, { id: 'desc' as const }];
/** For the public corrections page. */
export const listPublishedCorrections = () => db.correction.findMany({ where: { published: true }, orderBy: order });
export const listCorrections = async () => ({ corrections: await db.correction.findMany({ orderBy: order }) });

const dates = <T extends { occurredAt?: string; fixedAt?: string | null }>({ occurredAt, fixedAt, ...rest }: T) => ({ ...rest, ...(occurredAt ? { occurredAt: new Date(occurredAt) } : {}), ...(fixedAt !== undefined ? { fixedAt: fixedAt ? new Date(fixedAt) : null } : {}) });

export const createCorrection = (actorId: string, input: z.infer<typeof correctionSchema>) => db.$transaction(async (tx) => {
  const correction = await tx.correction.create({ data: { ...dates(input), occurredAt: new Date(input.occurredAt) } });
  await audit(tx, { actorId, action: 'correction.create', target: correction.id, meta: { published: input.published } });
  return { correction };
});

const mustExist = (row: unknown) => { if (!row) throw new AppError('NOT_FOUND', 'No correction with that id.'); };
export const updateCorrection = (actorId: string, id: string, input: z.infer<typeof correctionPatchSchema>) => db.$transaction(async (tx) => {
  const before = await tx.correction.findUnique({ where: { id } });
  mustExist(before);
  const correction = await tx.correction.update({ where: { id }, data: dates(input) });
  await audit(tx, { actorId, action: 'correction.update', target: id, meta: { fields: Object.keys(input), publishedBefore: before!.published, publishedAfter: correction.published } });
  return { correction };
});
export const deleteCorrection = (actorId: string, id: string) => db.$transaction(async (tx) => {
  const before = await tx.correction.findUnique({ where: { id } });
  mustExist(before);
  await tx.correction.delete({ where: { id } });
  await audit(tx, { actorId, action: 'correction.delete', target: id, meta: { title: before!.title, published: before!.published } });
  return { deleted: true };
});
