'use client';
import { Button, LinkButton } from '@/components/ui/button';

/** Shows no error details: they may contain internals. The digest joins this to server logs. */
export default function ErrorPage({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <div role="alert" className="mx-auto max-w-xl px-4 py-16">
      <h1 className="text-3xl">Something went wrong</h1>
      <p className="mt-2 text-ink-soft">This page did not load. Your saved work is not affected.</p>
      {error.digest ? <p className="mt-2 text-[13px] text-ink-faint">Reference {error.digest}</p> : null}
      <div className="mt-6 flex flex-wrap gap-3">
        <Button onClick={() => retry()}>Try again</Button>
        <LinkButton href="/" variant="secondary">Go to the start page</LinkButton>
      </div>
    </div>
  );
}
