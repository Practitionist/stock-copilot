import { cloneElement, useId, type ReactElement, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface ControlProps { id?: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean; required?: boolean }
export interface FieldProps {
  label: ReactNode;
  /** One control: Input, Textarea or Select. It receives id and the aria attributes. */
  children: ReactElement<ControlProps>;
  hint?: ReactNode;
  error?: string | null;
  required?: boolean;
  optional?: boolean;
  className?: string;
}
export function Field({ label, children, hint, error, required, optional, className }: FieldProps) {
  const auto = useId();
  const id = children.props.id ?? auto;
  const describedBy = [children.props['aria-describedby'], hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(' ');
  return (
    <div className={cn('flex min-w-0 flex-col gap-1', className)}>
      <label htmlFor={id} className="font-semibold">
        {label}
        {optional ? <span className="font-normal text-ink-faint"> (optional)</span> : null}
      </label>
      {hint ? <p id={`${id}-hint`} className="text-sm text-ink-soft">{hint}</p> : null}
      {cloneElement(children, { id, 'aria-describedby': describedBy || undefined, 'aria-invalid': error ? true : undefined, required: required ?? children.props.required })}
      {error ? <p id={`${id}-error`} className="text-sm font-semibold text-down">{error}</p> : null}
    </div>
  );
}
