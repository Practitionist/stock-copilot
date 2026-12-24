import type { ReactNode } from 'react';

/** Every legal text is a draft until a lawyer has reviewed it, and says so. */
export function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <article className="doc">
      <h1 className="text-4xl">{title}</h1>
      <p className="border-l-2 border-warn pl-3 font-semibold">Draft, pending legal review. Last edited 24 Dec 2026.</p>
      {children}
    </article>
  );
}
