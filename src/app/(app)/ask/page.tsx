import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { Suspense } from 'react';
import { NewFilings, RecentBoards } from '@/features/boards/recent';
import { AskScreen } from '@/features/copilot/ask-screen';
import { askContext, instrumentsById } from '@/features/copilot/queries';
import { readSplit, SPLIT_COOKIE } from '@/features/copilot/split';
import { suggestQuestions } from '@/features/copilot/suggestions';
import { WAITING_COOKIE } from '@/features/landing/waiting-question';
import { requireUser } from '@/server/auth/session';
import { marketService } from '@/server/market';

export const metadata: Metadata = { title: 'Ask' };
type Query = Record<'company' | 'q', string | string[] | undefined>;

export default async function AskPage({ searchParams }: { searchParams: Promise<Query> }) {
  const [user, query, jar] = await Promise.all([requireUser(), searchParams, cookies()]);
  const ids = [query.company ?? []].flat().slice(0, 5);
  const [context, companies, first] = await Promise.all([askContext(user.id), instrumentsById(ids, user.id), ids[0] ? marketService.getCompany(ids[0]) : null]);
  return (
    <AskScreen
      key={ids.join()} {...context} conversation={null} board={null} split={readSplit(jar.get(SPLIT_COOKIE)?.value)} companies={companies} question={(typeof query.q === 'string' ? query.q : ids.length ? '' : jar.get(WAITING_COOKIE)?.value ?? '').slice(0, 6000)}
      suggestions={first?.instrument.coverage && first.instrument.id === companies[0]?.id ? suggestQuestions(first) : []}
    >
      {/* Extras. The question box does not wait for them. */}
      <Suspense fallback={null}><RecentBoards userId={user.id} /></Suspense>
      <Suspense fallback={null}><NewFilings userId={user.id} /></Suspense>
    </AskScreen>
  );
}
