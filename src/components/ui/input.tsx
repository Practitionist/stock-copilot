import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';
import { controlBase, controlSize } from './styles';

export function Input({ className, type = 'text', ...props }: ComponentProps<'input'>) {
  return <input type={type} className={cn(controlBase, controlSize, className)} {...props} />;
}

export function Textarea({ className, rows = 4, ...props }: ComponentProps<'textarea'>) {
  return <textarea rows={rows} className={cn(controlBase, 'px-3 py-2', className)} {...props} />;
}
