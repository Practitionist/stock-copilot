import { useId, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface RadioOption { value: string; label: ReactNode; description?: ReactNode; disabled?: boolean }
export interface RadioGroupProps {
  name: string;
  legend: ReactNode;
  options: readonly RadioOption[];
  defaultValue?: string;
  /** Pass with onValueChange for a controlled group (client components only). */
  value?: string;
  onValueChange?: (value: string) => void;
  orientation?: 'vertical' | 'horizontal';
  required?: boolean;
  error?: string | null;
  className?: string;
}
export function RadioGroup({ name, legend, options, defaultValue, value, onValueChange, orientation = 'vertical', required, error, className }: RadioGroupProps) {
  const id = useId();
  return (
    <fieldset className={cn('min-w-0', className)} aria-describedby={error ? `${id}-error` : undefined}>
      <legend className="mb-1 font-semibold">{legend}</legend>
      <div className={cn('flex gap-x-6', orientation === 'vertical' ? 'flex-col' : 'flex-row flex-wrap')}>
        {options.map((o) => (
          <label key={o.value} className="flex min-h-11 cursor-pointer items-start gap-3 py-2 sm:min-h-0 sm:py-1">
            <input
              type="radio" name={name} value={o.value} required={required} disabled={o.disabled} className="mt-0.5 size-5 shrink-0 accent-pen"
              {...(onValueChange ? { checked: value === o.value, onChange: () => onValueChange(o.value) } : { defaultChecked: defaultValue === o.value })}
            />
            <span className="min-w-0">
              {o.label}
              {o.description ? <span className="block text-sm text-ink-soft">{o.description}</span> : null}
            </span>
          </label>
        ))}
      </div>
      {error ? <p id={`${id}-error`} className="text-sm text-down">{error}</p> : null}
    </fieldset>
  );
}
