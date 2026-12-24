import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { AskScreen } from '@/features/copilot/ask-screen';
import { ConversationNotFound, OpeningConversation } from '@/features/copilot/opening';
import { NEW_ADDRESS_COOKIE } from '@/features/copilot/pending-question';
import { askContext, conversationForScreen } from '@/features/copilot/queries';
import { requireUser } from '@/server/auth/session';
import { AppError } from '@/server/lib/errors';

export const metadata: Metadata = { title: 'Ask' };

export default async function ConversationPage({ params }: { params: Promise<{ conversationId: string }> }) {
  const [user, { conversationId }, jar] = await Promise.all([requireUser(), params, cookies()]);
  const [context, found] = await Promise.all([
    askContext(user.id),
    conversationForScreen(user.id, conversationId).catch((e: unknown) => { if (e instanceof AppError && e.code === 'NOT_FOUND') return null; throw e; }),
  ]);
  // An address this browser made a moment ago may not be stored yet, so it is looked for again before we give up.
  if (!found) return jar.get(NEW_ADDRESS_COOKIE)?.value === conversationId ? <OpeningConversation id={conversationId} /> : <ConversationNotFound />;
  const { conversation, companies } = found;
  // Stored a moment ago, and its question is about to follow.
  if (conversation.items.length === 0 && conversation.waiting) return <OpeningConversation id={conversationId} />;
  // The key changes when an answer lands from another tab, so the refreshed thread replaces the old one.
  return <AskScreen key={`${conversation.id}:${conversation.waiting}`} {...context} conversation={conversation} companies={companies} suggestions={[]} question="" />;
}
