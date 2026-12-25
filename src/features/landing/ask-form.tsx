import { ArrowUp } from 'lucide-react';
import { withoutDatabase } from '@/lib/database-url';
import { cn } from '@/lib/utils';
import { QUESTION_MAX } from './questions';

/** A plain form, so it works before any script. /start keeps the question and sends a new visitor through sign-up. */
export function AskForm({ id, className, label = 'Ask your own question', placeholder = 'For example: how much debt does Wipro have?' }: { id: string; className?: string; label?: string; placeholder?: string }) {
  if (withoutDatabase()) return <p className={className}>You can ask here once this test site is connected to its database.</p>;
  return (
    <form action="/start" method="post" className={className}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold">{label}</label>
      <div className="flex items-center gap-2 rounded-lg border border-rule-strong bg-surface p-1.5 pl-3.5 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-pen">
        <input id={id} name="q" type="text" required maxLength={QUESTION_MAX} autoComplete="off" enterKeyHint="send" placeholder={placeholder} className="min-h-11 w-full min-w-0 bg-transparent text-base outline-none placeholder:text-ink-faint sm:min-h-9" />
        <button type="submit" aria-label="Ask" className={cn('inline-flex size-11 shrink-0 items-center justify-center rounded-md bg-pen text-on-pen hover:bg-pen-hover sm:size-9')}><ArrowUp aria-hidden className="size-4.5" /></button>
      </div>
      <p className="mt-1.5 text-[13px] text-ink-soft">You create a free account first. Your question waits for you.</p>
    </form>
  );
}
