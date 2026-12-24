import { useId, type ComponentProps, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** Native checkbox with role="switch": submits with forms and needs no script. */
export function Switch({ label, description, className, id, ...props }: Omit<ComponentProps<'input'>, 'type' | 'role'> & { label: ReactNode; description?: ReactNode }) {
  const auto = useId();
  const inputId = id ?? auto;
  return (
    <div className={cn('flex items-start justify-between gap-4 py-1', className)}>
      <span className="min-w-0">
        <label htmlFor={inputId} className="cursor-pointer font-semibold">{label}</label>
        {description ? <span id={`${inputId}-desc`} className="block text-sm text-ink-soft">{description}</span> : null}
      </span>
      <span className="relative inline-flex h-11 w-12 shrink-0 items-center">
        <input type="checkbox" role="switch" id={inputId} aria-describedby={description ? `${inputId}-desc` : undefined} className="peer absolute inset-0 z-10 cursor-pointer opacity-0" {...props} />
        <span aria-hidden className="h-7 w-12 rounded-full border border-rule-strong bg-sunken peer-checked:border-pen peer-checked:bg-pen peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-pen peer-disabled:opacity-50" />
        <span aria-hidden className="absolute left-1 size-5 rounded-full bg-ink-soft transition-transform peer-checked:translate-x-5 peer-checked:bg-on-pen" />
      </span>
    </div>
  );
}
