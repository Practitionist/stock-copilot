import Link from 'next/link';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

export type ButtonVariant = 'primary' | 'secondary' | 'quiet' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

const VARIANT: Record<ButtonVariant, string> = {
  primary: 'bg-pen text-on-pen hover:bg-pen-hover',
  secondary: 'border border-rule-strong bg-surface text-ink hover:bg-sunken',
  quiet: 'text-pen hover:bg-pen-wash',
  danger: 'border border-down bg-surface text-down hover:bg-down-wash',
};
const SIZE: Record<ButtonSize, string> = {
  sm: 'min-h-11 px-3 text-sm sm:min-h-8',
  md: 'min-h-11 px-4 text-base sm:min-h-10',
  lg: 'min-h-12 px-5 text-base',
};
export function buttonClasses(variant: ButtonVariant = 'primary', size: ButtonSize = 'md', className?: string) {
  return cn(
    'inline-flex items-center justify-center gap-2 rounded-md text-center font-semibold transition-colors',
    'disabled:pointer-events-none disabled:opacity-55 aria-busy:opacity-55 data-disabled:pointer-events-none data-disabled:opacity-55',
    VARIANT[variant], SIZE[size], className,
  );
}

export interface ButtonProps extends ComponentProps<'button'> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Ignores presses and announces that work is in progress. The button is not disabled, which would drop the keyboard to the top of the page. Keep the label. */
  pending?: boolean;
}
export function Button({ variant, size, pending, className, children, disabled, type = 'button', onClick, ...props }: ButtonProps) {
  return (
    // Enter in a form presses its submit button, so this also stops a form being sent twice.
    <button type={type} className={buttonClasses(variant, size, className)} disabled={disabled && !pending} aria-disabled={pending || undefined} aria-busy={pending || undefined} onClick={pending ? (e) => e.preventDefault() : onClick} {...props}>
      {pending ? <span aria-hidden className="size-4 animate-spin rounded-full border-2 border-current border-r-transparent" /> : null}
      {children}
    </button>
  );
}

export function LinkButton({ variant, size, className, ...props }: ComponentProps<typeof Link> & { variant?: ButtonVariant; size?: ButtonSize }) {
  return <Link className={buttonClasses(variant, size, className)} {...props} />;
}
