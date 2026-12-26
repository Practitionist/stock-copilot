'use client';
import { Menu } from '@base-ui/react/menu';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { menuItem, popupBase, popupMotion } from './styles';

export type MenuEntry =
  | { type?: 'item'; label: ReactNode; onSelect: () => void; disabled?: boolean; danger?: boolean }
  | { type: 'link'; label: ReactNode; href: string }
  | { type: 'separator' }
  | { type: 'label'; label: ReactNode };

export interface DropdownMenuProps {
  /** Content of the trigger button. */
  trigger: ReactNode;
  triggerClassName?: string;
  triggerLabel?: string;
  items: readonly MenuEntry[];
  align?: 'start' | 'end';
  side?: 'bottom' | 'right';
  /** Names the open menu as a place of its own on the page. It sits outside the landmarks, as a layer over them. */
  landmark?: string;
}
export function DropdownMenu({ trigger, triggerClassName, triggerLabel, items, align = 'end', side = 'bottom', landmark }: DropdownMenuProps) {
  return (
    <Menu.Root>
      <Menu.Trigger className={triggerClassName} aria-label={triggerLabel}>{trigger}</Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner side={side} align={align} sideOffset={6} className="z-50" {...(landmark ? { role: 'navigation', 'aria-label': landmark } : {})}>
          <Menu.Popup className={cn(popupBase, popupMotion, 'min-w-52 py-1')}>
            {items.map((item, i) => {
              if (item.type === 'separator') return <Menu.Separator key={i} className="my-1 border-t border-rule" />;
              if (item.type === 'label') return <div key={i} className="px-3 py-1 text-[13px] text-ink-faint">{item.label}</div>;
              if (item.type === 'link') return <Menu.LinkItem key={i} className={menuItem} closeOnClick render={<Link href={item.href} />}>{item.label}</Menu.LinkItem>;
              return <Menu.Item key={i} className={cn(menuItem, item.danger && 'text-down')} disabled={item.disabled} onClick={item.onSelect}>{item.label}</Menu.Item>;
            })}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
