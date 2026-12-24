import { useId, type ComponentProps, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface ChoiceProps extends Omit<ComponentProps<'input'>, 'type'> { label: ReactNode; description?: ReactNode; error?: string | null }

/** Native checkbox with its label. The whole row is the touch target. */
export function Checkbox({ label, description, error, className, id, ...props }: ChoiceProps) {
  const auto = useId();
  const inputId = id ?? auto;
  const describedBy = [description ? `${inputId}-desc` : null, error ? `${inputId}-error` : null].filter(Boolean).join(' ') || undefined;
  return (
    <div className={cn('min-w-0', className)}>
      <label htmlFor={inputId} className="flex min-h-11 cursor-pointer items-start gap-3 py-2 sm:min-h-0 sm:py-1">
        <input type="checkbox" id={inputId} className="mt-0.5 size-5 shrink-0 accent-pen" aria-describedby={describedBy} aria-invalid={error ? true : undefined} {...props} />
        <span className="min-w-0">{label}</span>
      </label>
      {description ? <p id={`${inputId}-desc`} className="pl-8 text-sm text-ink-soft">{description}</p> : null}
      {error ? <p id={`${inputId}-error`} className="pl-8 text-sm text-down">{error}</p> : null}
    </div>
  );
}
