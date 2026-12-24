'use client';
import { ModalShell, type DialogProps } from './dialog';

/** A panel from an edge. Same behaviour as Dialog: focus trap, Escape and backdrop close. */
export function Sheet({ side = 'right', ...props }: DialogProps & { side?: 'right' | 'left' | 'bottom' }) {
  return <ModalShell placement={side} {...props} />;
}
