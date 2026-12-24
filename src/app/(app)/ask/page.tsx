import type { Metadata } from 'next';
import { AskScreen } from '@/features/copilot/ask-screen';
import { askContext, instrumentsById, listConversations } from '@/features/copilot/queries';
import { suggestQuestions } from '@/features/copilot/suggestions';
import { requireUser } from '@/server/auth/session';
import { marketService } from '@/server/market';

export const metadata: Metadata = { title: 'Ask' };
type Query = Record<'company' | 'q', string | string[] | undefined>;

export default async function AskPage({ searchParams }: { searchParams: Promise<Query> }) {
  const [user, query] = await Promise.all([requireUser(), searchParams]);
  const ids = [query.company ?? []].flat().slice(0, 5);
  const [context, companies, recent, first] = await Promise.all([askContext(user.id), instrumentsById(ids), listConversations(user.id, 8), ids[0] ? marketService.getCompany(ids[0]) : null]);
  return <AskScreen key={ids.join()} {...context} conversation={null} companies={companies} suggestions={first?.instrument.coverage && first.instrument.id === companies[0]?.id ? suggestQuestions(first) : []} question={(typeof query.q === 'string' ? query.q : '').slice(0, 6000)} recent={recent} />;
}
