'use client';
import { Pencil } from 'lucide-react';
import { iconButton } from '@/components/ui/styles';
import type { HoldingView } from '@/contracts';
import { HoldingDialog } from './holding-dialog';

export function EditHolding({ portfolioId, holding }: { portfolioId: string; holding: HoldingView }) {
  return <HoldingDialog portfolioId={portfolioId} holding={holding} trigger={<button type="button" className={iconButton} aria-label={`Edit or remove ${holding.instrument.name}`}><Pencil aria-hidden className="size-4" /></button>} />;
}
