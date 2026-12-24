import type { ExplainedPart } from '@/lib/glossary';

/** Text whose terms are explained right after they first appear. */
export function Explained({ parts }: { parts: readonly ExplainedPart[] }) {
  return parts.map((p, i) => <span key={i}>{p.text}{p.meaning ? <span className="text-ink-soft"> ({p.meaning})</span> : null}</span>);
}
