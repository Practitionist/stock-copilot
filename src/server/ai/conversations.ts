import 'server-only';
import { messageContentSchema, type MessageContent } from '@/contracts';
import { db } from '@/server/db';
import { AppError } from '@/server/lib/errors';

export interface ConversationSummary { id: string; title: string; instrumentId: string | null; updatedAt: string }
export interface ConversationView extends ConversationSummary { messages: { id: string; role: 'user' | 'assistant'; runId: string | null; createdAt: string; content: MessageContent }[] }

const missing = () => new AppError('NOT_FOUND', 'We could not find that conversation.');

export async function listConversations(userId: string, limit = 50): Promise<ConversationSummary[]> {
  const rows = await db.conversation.findMany({ where: { userId }, orderBy: { updatedAt: 'desc' }, take: limit });
  return rows.map((c) => ({ id: c.id, title: c.title, instrumentId: c.instrumentId, updatedAt: c.updatedAt.toISOString() }));
}

export async function getConversation(userId: string, id: string): Promise<ConversationView> {
  const c = await db.conversation.findFirst({ where: { id, userId }, include: { messages: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: 400 } } });
  if (!c) throw missing();
  return {
    id: c.id, title: c.title, instrumentId: c.instrumentId, updatedAt: c.updatedAt.toISOString(),
    messages: c.messages.flatMap((m) => {
      const content = messageContentSchema.safeParse(m.content);
      return content.success ? [{ id: m.id, role: m.role === 'user' ? 'user' as const : 'assistant' as const, runId: m.runId, createdAt: m.createdAt.toISOString(), content: content.data }] : [];
    }),
  };
}

/** Removes the chat and the question and answer text held on its runs. The run rows stay as a record of cost and checks. */
export async function deleteConversation(userId: string, id: string): Promise<void> {
  await db.$transaction(async (tx) => {
    const { count } = await tx.conversation.deleteMany({ where: { id, userId } });
    if (!count) throw missing();
    await tx.aiRun.updateMany({ where: { conversationId: id, userId, status: { in: ['QUEUED', 'RUNNING', 'VALIDATING'] } }, data: { status: 'CANCELLED', error: 'conversation_deleted', finishedAt: new Date() } });
    await tx.aiRun.updateMany({ where: { conversationId: id, userId }, data: { input: { deleted: true }, output: { deleted: true }, evidence: {}, conversationId: null } });
  });
}
