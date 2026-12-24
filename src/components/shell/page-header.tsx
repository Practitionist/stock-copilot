import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** The h1 of a screen, with one primary action at most. */
export function PageHeader({ title, description, actions, className }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <header className={cn('mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3 border-b border-rule pb-4', className)}>
      <div className="min-w-0">
        <h1 className="text-3xl break-words">{title}</h1>
        {description ? <p className="mt-1 max-w-prose text-ink-soft">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </header>
  );
}
