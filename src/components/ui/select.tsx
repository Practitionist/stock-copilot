import { ChevronDown } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { controlBase, controlSize } from './styles';

export interface SelectOption { value: string; label: string; disabled?: boolean }

/** The native control: it works before hydration, in plain forms, and uses the phone's own picker. */
export function Select({ options, placeholder, className, children, ...props }: ComponentProps<'select'> & { options?: readonly SelectOption[]; placeholder?: string; children?: ReactNode }) {
  return (
    <span className={cn('relative block min-w-0', className)}>
      <select className={cn(controlBase, controlSize, 'appearance-none pr-10')} {...props}>
        {placeholder ? <option value="">{placeholder}</option> : null}
        {options?.map((o) => <option key={o.value} value={o.value} disabled={o.disabled}>{o.label}</option>)}
        {children}
      </select>
      <ChevronDown aria-hidden className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-ink-soft" />
    </span>
  );
}
