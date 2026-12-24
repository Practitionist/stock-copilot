import type { ReactNode } from 'react';
import { AppShell } from '@/components/shell/app-shell';
import type { SessionUser } from '@/contracts';
import { billingService } from '@/server/billing';
import { log } from '@/server/lib/log';
import { countUnread } from './queries';

/** The signed-in frame with its two counters. They are extras: the page does not wait for them, and still opens if one fails. */
export function InvestorShell({ user, children }: { user: SessionUser; children: ReactNode }) {
  const optional = <T,>(name: string, work: Promise<T>): Promise<T | null> => work.catch(() => { log.warn('shell.counter_failed', { name }); return null; });
  return <AppShell user={user} allowance={optional('allowance', billingService.getAllowance(user.id))} unreadCount={optional('unread', countUnread(user.id)).then((n) => n ?? 0)}>{children}</AppShell>;
}
