import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { AskScreen } from '@/features/copilot/ask-screen';
import { OpeningConversation } from '@/features/copilot/opening';
import { askContext, conversationForScreen } from '@/features/copilot/queries';
import { requireUser } from '@/server/auth/session';
import { AppError } from '@/server/lib/errors';

export const metadata: Metadata = { title: 'Ask' };

export default async function ConversationPage({ params }: { params: Promise<{ conversationId: string }> }) {
  const [user, { conversationId }] = await Promise.all([requireUser(), params]);
  const [context, found] = await Promise.all([
    askContext(user.id),
    conversationForScreen(user.id, conversationId).catch((e: unknown) => { if (e instanceof AppError && e.code === 'NOT_FOUND') return null; throw e; }),
  ]);
  // An address made by the browser a moment ago may not be stored yet, so it is looked for again before we give up.
  if (!found) { if (z.uuid().safeParse(conversationId).success) return <OpeningConversation id={conversationId} />; notFound(); }
  const { conversation, companies } = found;
  // Stored a moment ago, and its question is about to follow.
  if (conversation.items.length === 0 && conversation.waiting) return <OpeningConversation id={conversationId} />;
  // The key changes when an answer lands from another tab, so the refreshed thread replaces the old one.
  return <AskScreen key={`${conversation.id}:${conversation.waiting}`} {...context} conversation={conversation} companies={companies} suggestions={[]} question="" />;
}
