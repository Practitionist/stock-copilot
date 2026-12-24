import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** A ruled section of a long screen. */
export function Section({ id, title, description, children, className }: { id?: string; title: string; description?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section id={id} className={cn('flex min-w-0 flex-col gap-4 border-t border-rule py-8 first:border-t-0 first:pt-0', className)}>
      <div>
        <h2 className="text-2xl">{title}</h2>
        {description ? <p className="mt-1 max-w-prose text-ink-soft">{description}</p> : null}
      </div>
      {children}
    </section>
  );
}

/** Errors are announced; an empty one takes no space. */
export function ErrorText({ children }: { children: ReactNode }) {
  return <p role="alert" className="font-semibold text-down empty:hidden">{children}</p>;
}
