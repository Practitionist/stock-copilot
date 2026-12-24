import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@/lib/utils';

/*
 * Ruled table. With `stack`, each row becomes a labelled block below 640px. Explicit roles keep the
 * table semantics that CSS display changes would otherwise remove.
 */
export function Table({ stack, caption, hideCaption, className, children, ...props }: ComponentProps<'table'> & { stack?: boolean; caption: ReactNode; hideCaption?: boolean }) {
  return (
    <div className={cn('max-w-full', stack ? 'sm:overflow-x-auto' : 'overflow-x-auto')} {...(stack ? {} : { tabIndex: 0, role: 'region', 'aria-label': typeof caption === 'string' ? caption : 'Table' })}>
      <table role="table" data-stack={stack || undefined} className={cn('w-full border-collapse text-left text-sm', stack && 'table-stack', className)} {...props}>
        <caption className={hideCaption ? 'sr-only' : 'pb-2 text-left font-semibold'}>{caption}</caption>
        {children}
      </table>
    </div>
  );
}
export function THead(props: ComponentProps<'thead'>) { return <thead role="rowgroup" {...props} />; }
export function TBody(props: ComponentProps<'tbody'>) { return <tbody role="rowgroup" {...props} />; }
export function Tr({ className, ...props }: ComponentProps<'tr'>) { return <tr role="row" className={cn('border-b border-rule', className)} {...props} />; }
export function Th({ numeric, className, scope = 'col', ...props }: ComponentProps<'th'> & { numeric?: boolean }) {
  return <th role={scope === 'row' ? 'rowheader' : 'columnheader'} scope={scope} className={cn('px-2 in-data-stack:max-sm:px-0 py-2 align-bottom font-semibold first:pl-0 last:pr-0', scope === 'col' && 'border-b border-rule-strong text-ink-soft', numeric && 'text-right', className)} {...props} />;
}
/** `label` is shown before the value in stacked mode: pass the column heading. */
export function Td({ numeric, label, className, ...props }: ComponentProps<'td'> & { numeric?: boolean; label?: string }) {
  return <td role="cell" data-label={label} className={cn('px-2 in-data-stack:max-sm:px-0 py-2 align-top first:pl-0 last:pr-0', numeric && 'tabular text-right', className)} {...props} />;
}
