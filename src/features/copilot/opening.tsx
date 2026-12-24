'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { PageHeader } from '@/components/shell/page-header';
import { Button } from '@/components/ui/button';
import { recallQuestion } from './pending-question';
import { ProgressSteps } from './progress';

const LOOKS = 6;
const EVERY_MS = 1500;
/** For an address that is not this person's, was deleted, or never existed. All three read the same, so an address tells nothing. */
export function ConversationNotFound({ question = null }: { question?: string | null }) {
  return (
    <div className="max-w-3xl">
      <PageHeader title="We could not find this conversation" description={question ? 'Your question did not reach us. Nothing was used from your allowance.' : 'It may have been deleted, or the address is not complete.'} />
      {question ? <form action="/start" method="post"><input type="hidden" name="q" value={question} /><Button type="submit">Ask it again</Button></form> : <Link href="/ask" className="text-pen underline underline-offset-4">Ask a new question</Link>}
    </div>
  );
}

/** Shown when an address made a moment ago is not stored yet. It looks again a few times, then says so and gives the question back. */
export function OpeningConversation({ id }: { id: string }) {
  const router = useRouter();
  const [looks, setLooks] = useState(0);
  const question = useSyncExternalStore(() => () => undefined, () => recallQuestion(id), () => null);
  const over = looks >= LOOKS;
  useEffect(() => {
    if (over) return;
    const timer = setTimeout(() => { setLooks((n) => n + 1); router.refresh(); }, EVERY_MS);
    return () => clearTimeout(timer);
  }, [looks, over, router]);
  if (over) return <ConversationNotFound question={question} />;
  return (
    <div className="max-w-3xl space-y-4">
      <h1 className="text-xl break-words">{question ?? 'Opening your question'}</h1>
      <ProgressSteps steps={['Opening your question']} reconnecting={false} deep={false} />
    </div>
  );
}
