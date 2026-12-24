'use client';
import { Button, LinkButton } from '@/components/ui/button';

export default function AppError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <div role="alert" className="max-w-prose">
      <h1 className="text-3xl">This page did not load</h1>
      <p className="mt-2 text-ink-soft">Something went wrong on our side. Your saved theses, questions and documents are not affected.</p>
      {error.digest ? <p className="mt-2 text-[13px] text-ink-faint">Reference {error.digest}</p> : null}
      <div className="mt-6 flex flex-wrap gap-3">
        <Button onClick={() => retry()}>Try again</Button>
        <LinkButton href="/home" variant="secondary">Go to home</LinkButton>
      </div>
    </div>
  );
}
