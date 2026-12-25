import Link from 'next/link';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export function DataGapNote({ gaps, title = 'What we could not find', className }: { gaps: string | readonly string[]; title?: string; className?: string }) {
  const list = typeof gaps === 'string' ? [gaps] : gaps;
  if (list.length === 0) return null;
  return (
    <div className={cn('border-l-2 border-dashed border-rule-strong pl-3 text-sm', className)}>
      <p className="font-semibold">{title}</p>
      {list.length === 1 ? <p className="text-ink-soft">{list[0]}</p> : <ul className="list-disc pl-5 text-ink-soft">{list.map((g) => <li key={g}>{g}</li>)}</ul>}
    </div>
  );
}

/** Pass policy AI_DISCLOSURE from a server component (or the message's own disclosure). */
export function AiDisclosure({ text, className }: { text: string; className?: string }) {
  return <p className={cn('border-t border-rule pt-2 text-[13px] text-ink-faint', className)}>{text} <Link href="/methodology/answers" className="underline underline-offset-4 hover:text-ink">How we check answers</Link></p>;
}

export function EmptyState({ title, children, action, headingLevel = 2, className }: { title: string; children?: ReactNode; action?: ReactNode; headingLevel?: 2 | 3; className?: string }) {
  const Heading = `h${headingLevel}` as const;
  return (
    <div className={cn('flex flex-col items-start gap-3 border-y border-rule py-8', className)}>
      <Heading className="text-xl">{title}</Heading>
      {children ? <div className="max-w-prose text-ink-soft">{children}</div> : null}
      {action}
    </div>
  );
}
