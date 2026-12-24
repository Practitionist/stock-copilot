import 'server-only';
import type { z } from 'zod';
import type { PrivacyOverview, nomineeSchema, privacyRequestSchema } from '@/contracts';
import { db } from '@/server/db';

export const RESPONSE_DAYS = 90;
export const dueDate = (from = new Date()) => new Date(from.getTime() + RESPONSE_DAYS * 86_400_000);

export async function createPrivacyRequest(userId: string, input: z.infer<typeof privacyRequestSchema>): Promise<PrivacyOverview['requests'][number]> {
  const r = await db.privacyRequest.create({ data: { userId, type: input.type, details: input.details, dueAt: dueDate() } });
  return { id: r.id, type: r.type, status: r.status, dueAt: r.dueAt.toISOString(), createdAt: r.createdAt.toISOString() };
}

export async function setNominee(userId: string, input: z.infer<typeof nomineeSchema>) {
  const { name, contact } = await db.nominee.upsert({ where: { userId }, update: input, create: { userId, ...input } });
  return { nominee: { name, contact } };
}
export async function removeNominee(userId: string) {
  await db.nominee.deleteMany({ where: { userId } });
  return { nominee: null };
}
