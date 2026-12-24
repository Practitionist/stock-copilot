'use client';
import type { ReactElement } from 'react';
import { Sheet } from '@/components/ui/sheet';
import type { Citation } from '@/contracts';
import { EvidenceList } from './evidence-list';

export interface EvidenceSheetProps {
  citations: readonly Citation[];
  numbers?: Readonly<Record<string, number>>;
  title?: string;
  trigger?: ReactElement;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}
export function EvidenceSheet({ citations, numbers, title, trigger, open, onOpenChange }: EvidenceSheetProps) {
  return (
    <Sheet title={title ?? (citations.length === 1 ? 'Source' : `Sources (${citations.length})`)} trigger={trigger} open={open} onOpenChange={onOpenChange}>
      <EvidenceList citations={citations} numbers={numbers} />
    </Sheet>
  );
}
