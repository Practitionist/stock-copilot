import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { AskScreen } from '@/features/copilot/ask-screen';
import { OpeningConversation } from '@/features/copilot/opening';
import { askContext, conversationForScreen } from '@/features/copilot/queries';
import { readSplit, SPLIT_COOKIE } from '@/features/copilot/split';
import { requireUser } from '@/server/auth/session';
import { getBoardOfConversation } from '@/server/boards';
import { AppError } from '@/server/lib/errors';

export const metadata: Metadata = { title: 'Ask' };

export default async function ConversationPage({ params, searchParams }: { params: Promise<{ conversationId: string }>; searchParams: Promise<{ view?: string | string[] }> }) {
  const [user, { conversationId }, { view }, jar] = await Promise.all([requireUser(), params, searchParams, cookies()]);
  // The board asks first: it needs the most trips, and only a few can run at the same time.
  const [board, found, context] = await Promise.all([
    getBoardOfConversation(user.id, conversationId),
    conversationForScreen(user.id, conversationId).catch((e: unknown) => { if (e instanceof AppError && e.code === 'NOT_FOUND') return null; throw e; }),
    askContext(user.id),
  ]);
  // An address made by the browser a moment ago may not be stored yet, so it is looked for again before we give up.
  if (!found) { if (z.uuid().safeParse(conversationId).success) return <OpeningConversation id={conversationId} />; notFound(); }
  const { conversation, companies } = found;
  // Stored a moment ago, and its question is about to follow.
  if (conversation.items.length === 0 && conversation.waiting) return <OpeningConversation id={conversationId} />;
  // The key changes when an answer lands from another tab, so the refreshed thread replaces the old one.
  return <AskScreen key={`${conversation.id}:${conversation.waiting}`} {...context} board={board} side={view === 'board' ? 'board' : 'chat'} split={readSplit(jar.get(SPLIT_COOKIE)?.value)} conversation={conversation} companies={companies} suggestions={[]} question="" />;
}
