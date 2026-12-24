'use client';
import { Button, type ButtonVariant } from '@/components/ui/button';
import { HoldingDialog } from './holding-dialog';

export function AddHolding({ portfolioId, label = 'Add a holding', variant = 'primary' }: { portfolioId: string; label?: string; variant?: ButtonVariant }) {
  return <HoldingDialog portfolioId={portfolioId} trigger={<Button variant={variant}>{label}</Button>} />;
}
