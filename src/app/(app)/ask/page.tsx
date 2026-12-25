import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { Suspense } from 'react';
import { NewFilings, RecentBoards } from '@/features/boards/recent';
import { AskScreen } from '@/features/copilot/ask-screen';
import { askContext, documentsForScreen, instrumentsById } from '@/features/copilot/queries';
import { readSplit, SPLIT_COOKIE } from '@/features/copilot/split';
import { suggestQuestions } from '@/features/copilot/suggestions';
import { WAITING_COOKIE } from '@/features/landing/waiting-question';
import { requireUser } from '@/server/auth/session';
import { keptMarket } from '@/server/market/kept';

export const metadata: Metadata = { title: 'Ask' };
type Query = Record<'company' | 'q' | 'doc', string | string[] | undefined>;

export default async function AskPage({ searchParams }: { searchParams: Promise<Query> }) {
  const [user, query, jar] = await Promise.all([requireUser(), searchParams, cookies()]);
  const ids = [query.company ?? []].flat().slice(0, 5);
  const docs = [query.doc ?? []].flat();
  const [documents, context, companies, first] = await Promise.all([documentsForScreen(user.id, docs), askContext(user.id), instrumentsById(ids, user.id), ids[0] ? keptMarket.getCompany(ids[0]) : null]);
  return (
    <AskScreen
      key={[...ids, ...docs].join()} documents={documents} {...context} conversation={null} board={null} split={readSplit(jar.get(SPLIT_COOKIE)?.value)} companies={companies} question={(typeof query.q === 'string' ? query.q : ids.length || docs.length ? '' : jar.get(WAITING_COOKIE)?.value ?? '').slice(0, 6000)}
      suggestions={first?.instrument.coverage && first.instrument.id === companies[0]?.id ? suggestQuestions(first) : []}
    >
      {/* Extras. The question box does not wait for them. */}
      <Suspense fallback={null}><RecentBoards userId={user.id} /></Suspense>
      <Suspense fallback={null}><NewFilings userId={user.id} /></Suspense>
    </AskScreen>
  );
}
