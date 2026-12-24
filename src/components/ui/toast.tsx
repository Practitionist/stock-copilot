'use client';
import { Toast as Base } from '@base-ui/react/toast';
import { X } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { iconButton } from './styles';

export interface ToastInput { title: string; description?: string; tone?: 'neutral' | 'error'; timeout?: number; /** One button, such as Undo. Closes the message. */ action?: { label: string; onClick: () => void } }

function ToastList() {
  const { toasts } = Base.useToastManager();
  return toasts.map((toast) => (
    <Base.Root key={toast.id} toast={toast} className={cn('flex items-start gap-2 rounded-md border bg-surface py-2 pr-2 pl-4 shadow-lg transition-[opacity,translate] data-ending-style:opacity-0 data-starting-style:translate-y-3 data-starting-style:opacity-0', toast.type === 'error' ? 'border-down' : 'border-rule-strong')}>
      <Base.Content className="min-w-0 flex-1 py-1">
        <Base.Title className={cn('font-semibold', toast.type === 'error' && 'text-down')} />
        <Base.Description className="text-sm text-ink-soft" />
      </Base.Content>
      {toast.actionProps ? <Base.Action className="min-h-11 shrink-0 rounded-md px-3 font-semibold text-pen underline underline-offset-4 hover:bg-sunken sm:min-h-9" /> : null}
      <Base.Close className={iconButton} aria-label="Dismiss"><X aria-hidden className="size-4" /></Base.Close>
    </Base.Root>
  ));
}

/** Mounted once in the root layout. */
export function ToastProvider({ children }: { children: ReactNode }) {
  return (
    <Base.Provider limit={3}>
      {children}
      <Base.Portal>
        <Base.Viewport className="fixed right-3 bottom-20 left-3 z-[60] flex flex-col gap-2 sm:bottom-4 sm:left-auto sm:w-96">
          <ToastList />
        </Base.Viewport>
      </Base.Portal>
    </Base.Provider>
  );
}

/** const toast = useToast(); toast({ title: 'Saved' }) */
export function useToast() {
  const manager = Base.useToastManager();
  const { add, close } = manager;
  return useMemo(() => ({ title, description, tone = 'neutral', timeout, action }: ToastInput) => {
    // An offer to undo needs longer: it has to be read, decided on and reached.
    const id: string = add({
      title, description, type: tone, priority: tone === 'error' ? 'high' : 'low', timeout: timeout ?? (tone === 'error' || action ? 10000 : 5000),
      ...(action ? { actionProps: { children: action.label, onClick: () => { close(id); action.onClick(); } } } : {}),
    });
    return id;
  }, [add, close]);
}
