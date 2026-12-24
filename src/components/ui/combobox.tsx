'use client';
import { Combobox as Base } from '@base-ui/react/combobox';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { controlBase, controlSize, menuItem, popupBase, popupMotion } from './styles';

export interface ComboboxProps<T> {
  items: readonly T[];
  getKey: (item: T) => string;
  getLabel: (item: T) => string;
  renderItem?: (item: T) => ReactNode;
  value?: T | null;
  defaultValue?: T | null;
  onValueChange?: (item: T | null) => void;
  /** Called as the user types. Pass it with `external` when the server does the filtering. */
  onQueryChange?: (query: string) => void;
  external?: boolean;
  /** Enter was pressed while no item is highlighted: the list is still loading, or it was closed. */
  onBareEnter?: () => void;
  status?: ReactNode;
  emptyText?: string;
  placeholder?: string;
  label: string;
  hideLabel?: boolean;
  /** Adds a form field with the selected item's key. */
  name?: string;
  id?: string;
  className?: string;
  inputClassName?: string;
}

export function Combobox<T>({ items, getKey, getLabel, renderItem, value, defaultValue, onValueChange, onQueryChange, external, onBareEnter, status, emptyText = 'No matches', placeholder, label, hideLabel, name, id, className, inputClassName }: ComboboxProps<T>) {
  return (
    <Base.Root
      items={items as T[]} value={value} defaultValue={defaultValue}
      onValueChange={(item) => onValueChange?.((item as T | null) ?? null)}
      onInputValueChange={(query, details) => { if (details.reason !== 'item-press') onQueryChange?.(query); }}
      itemToStringLabel={(item: T) => getLabel(item)}
      itemToStringValue={(item: T) => getKey(item)}
      isItemEqualToValue={(a: T, b: T) => getKey(a) === getKey(b)}
      filter={external ? null : undefined} name={name} autoHighlight
    >
      <div className={cn('flex min-w-0 flex-col gap-1', className)}>
        <label htmlFor={id} className={hideLabel ? 'sr-only' : 'font-semibold'}>{label}</label>
        <Base.Input id={id} aria-label={label} placeholder={placeholder} className={cn(controlBase, controlSize, inputClassName)}
          onKeyDown={(e) => { if (!onBareEnter || e.key !== 'Enter' || e.nativeEvent.isComposing || e.currentTarget.getAttribute('aria-activedescendant')) return; e.preventDefault(); /* It would close the list and empty the box. */ e.preventBaseUIHandler(); onBareEnter(); }} />
      </div>
      <Base.Portal>
        <Base.Positioner sideOffset={4} collisionPadding={8} className="z-50">
          <Base.Popup className={cn(popupBase, popupMotion, 'max-h-[min(22rem,var(--available-height))] w-[max(var(--anchor-width),min(20rem,var(--available-width)))] overflow-y-auto overscroll-contain')}>
            <Base.Status className="px-3 py-2 text-sm text-ink-soft empty:hidden">{status}</Base.Status>
            <Base.Empty className="px-3 py-3 text-sm text-ink-soft empty:hidden">{status ? null : emptyText}</Base.Empty>
            <Base.List className="py-1 data-empty:py-0">
              {(item: T) => (
                <Base.Item key={getKey(item)} value={item} className={cn(menuItem, 'cursor-pointer')}>
                  {renderItem ? renderItem(item) : getLabel(item)}
                </Base.Item>
              )}
            </Base.List>
          </Base.Popup>
        </Base.Positioner>
      </Base.Portal>
    </Base.Root>
  );
}
