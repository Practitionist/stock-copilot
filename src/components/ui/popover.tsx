'use client';
import { Popover as Base } from '@base-ui/react/popover';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { popupBase, popupMotion } from './styles';

export interface PopoverProps {
  trigger: ReactNode;
  children: ReactNode;
  title?: ReactNode;
  triggerClassName?: string;
  triggerProps?: ComponentProps<typeof Base.Trigger>;
  side?: 'top' | 'bottom' | 'left' | 'right';
  align?: 'start' | 'center' | 'end';
  className?: string;
}
/** `trigger` is the button's content; the button itself is provided. */
export function Popover({ trigger, children, title, triggerClassName, triggerProps, side = 'bottom', align = 'center', className }: PopoverProps) {
  return (
    <Base.Root>
      <Base.Trigger className={triggerClassName} {...triggerProps}>{trigger}</Base.Trigger>
      <Base.Portal>
        <Base.Positioner side={side} align={align} sideOffset={6} collisionPadding={12} className="z-50">
          <Base.Popup className={cn(popupBase, popupMotion, 'max-w-[min(20rem,var(--available-width))] px-3 py-2 text-left text-sm font-normal whitespace-normal', className)}>
            {title ? <Base.Title className="font-semibold">{title}</Base.Title> : null}
            <Base.Description render={<div />}>{children}</Base.Description>
          </Base.Popup>
        </Base.Positioner>
      </Base.Portal>
    </Base.Root>
  );
}
