'use client';
import type { Citation } from '@/contracts';
import { sourceLabel } from '@/lib/source-label';
import { cn } from '@/lib/utils';
import { EvidenceSheet } from './evidence-sheet';

/* The chip stays small in running text; the pseudo-element widens the pointer target. */
const CHIP = 'relative mx-0.5 inline-flex cursor-pointer items-center rounded-sm bg-marker font-semibold text-on-marker after:absolute after:-inset-2 hover:underline';

/** A numbered highlighter mark in running text. Opens the evidence for that one citation. */
export function CitationMark({ citation, n, className }: { citation: Citation; n: number; className?: string }) {
  const name = citation.type === 'passage' ? citation.filingTitle : citation.label;
  return (
    <EvidenceSheet
      citations={[citation]} numbers={{ [citation.id]: n }}
      trigger={<button type="button" className={cn(CHIP, 'tabular h-5 min-w-5 justify-center px-1 align-[0.1em] text-[13px] leading-none', className)} aria-label={`Source ${n}: ${name}`}>{n}</button>}
    />
  );
}

/** A labelled source button: "Annual report 2025, p. 41" or "3 sources". */
export function SourceChip({ citations, label, className }: { citations: Citation | readonly Citation[]; label?: string; className?: string }) {
  const list: readonly Citation[] = 'id' in citations ? [citations] : citations;
  const first = list[0];
  if (!first) return null;
  const auto = list.length > 1 ? `${list.length} sources`
    : first.type === 'passage' ? `${first.filingTitle}${first.page == null ? '' : `, p. ${first.page}`}` : sourceLabel(first.provenance.source);
  return (
    <EvidenceSheet
      citations={list}
      trigger={<button type="button" className={cn(CHIP, 'min-h-6 max-w-full px-2 text-left text-[13px]', className)} aria-label={`Show source: ${label ?? auto}`}>{label ?? auto}</button>}
    />
  );
}
