'use client';
import { Dialog as Base } from '@base-ui/react/dialog';
import { X } from 'lucide-react';
import { useRef, type ReactElement, type ReactNode, type RefObject } from 'react';
import { cn } from '@/lib/utils';
import { useBackCloses } from './back-closes';
import { iconButton } from './styles';

export interface DialogProps {
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  /** A single element, usually <Button>. Omit when controlling `open` yourself. */
  trigger?: ReactElement;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  footer?: ReactNode;
  className?: string;
}
type Placement = 'center' | 'right' | 'left' | 'bottom';

const PLACEMENT: Record<Placement, string> = {
  center: 'top-1/2 left-1/2 max-h-[85dvh] w-[min(32rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-lg border data-starting-style:scale-95',
  right: 'inset-y-0 right-0 w-[min(28rem,100vw)] border-l data-starting-style:translate-x-8',
  left: 'inset-y-0 left-0 w-[min(20rem,85vw)] border-r data-starting-style:-translate-x-8',
  bottom: 'inset-x-0 bottom-0 max-h-[85dvh] rounded-t-lg border-t data-starting-style:translate-y-8',
};

/** Inside the popup, so it is there exactly as long as the panel is open. */
function BackCloses({ actions }: { actions: RefObject<Base.Root.Actions | null> }) { useBackCloses(actions); return null; }

export function ModalShell({ title, description, children, trigger, footer, className, placement, ...root }: DialogProps & { placement: Placement }) {
  const actions = useRef<Base.Root.Actions | null>(null);
  return (
    <Base.Root {...root} actionsRef={actions}>
      {trigger ? <Base.Trigger render={trigger} /> : null}
      <Base.Portal>
        <Base.Backdrop className="fixed inset-0 z-40 bg-black/45 transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0" />
        <Base.Popup
          className={cn(
            'fixed z-50 flex flex-col border-rule-strong bg-surface text-ink shadow-xl outline-none transition-[opacity,translate,scale] duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0',
            PLACEMENT[placement], className,
          )}
        >
          <BackCloses actions={actions} />
          <div className="flex items-start justify-between gap-3 border-b border-rule py-2 pr-2 pl-5">
            <div className="min-w-0 py-2">
              <Base.Title className="font-display text-xl leading-tight">{title}</Base.Title>
              {description ? <Base.Description className="mt-1 text-sm text-ink-soft">{description}</Base.Description> : null}
            </div>
            <Base.Close className={iconButton} aria-label="Close"><X aria-hidden className="size-5" /></Base.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">{children}</div>
          {footer ? <div className="flex flex-wrap justify-end gap-2 border-t border-rule px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">{footer}</div> : null}
        </Base.Popup>
      </Base.Portal>
    </Base.Root>
  );
}

export function Dialog(props: DialogProps) { return <ModalShell placement="center" {...props} />; }
/** Wrap a Button to close the dialog on click: <DialogClose render={<Button variant="secondary" />}>Cancel</DialogClose> */
export const DialogClose = Base.Close;
