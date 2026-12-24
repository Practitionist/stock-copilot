import Link from 'next/link';
import { BRAND } from '@/lib/brand';
import { Suspense, type ReactNode } from 'react';
import { Logo, LogoMark } from '@/components/brand/logo';
import type { AllowanceView, SessionUser } from '@/contracts';
import { AccountMenu } from './account-menu';
import { AllowanceIndicator } from './allowance-indicator';
import { BottomNav, SideNav } from './app-nav';
import { CompanySearch } from './company-search';
import { OfflineNotice } from './offline-notice';
import { SkipLink } from './skip-link';

export interface AppShellProps { user: SessionUser; /** May still be on its way: the frame is shown at once and this fills in. */ allowance?: AllowanceView | null | Promise<AllowanceView | null>; unreadCount?: number | Promise<number>; children: ReactNode }

async function Allowance({ value }: { value: AppShellProps['allowance'] }) {
  const allowance = await value;
  return allowance ? <AllowanceIndicator allowance={allowance} /> : null;
}
async function UnreadBadge({ count }: { count: AppShellProps['unreadCount'] }) {
  const n = (await count) ?? 0;
  return n > 0 ? <span className="tabular ml-auto rounded-sm border border-pen px-1.5 text-[13px] leading-5 font-semibold text-pen">{n > 99 ? '99+' : n}<span className="sr-only"> unread</span></span> : null;
}
async function UnreadDot({ count }: { count: AppShellProps['unreadCount'] }) {
  const n = (await count) ?? 0;
  return n > 0 ? <><span aria-hidden className="absolute top-2 right-1/2 -mr-4 size-2 rounded-full bg-pen" /><span className="sr-only">, {n} unread</span></> : null;
}

/** Signed-in frame. Renders <main>; screens must not add their own. On short screens (a phone on its side, or a zoomed page) the bars scroll away. */
export function AppShell({ user, allowance, unreadCount, children }: AppShellProps) {
  const unread = <Suspense fallback={null}><UnreadBadge count={unreadCount} /></Suspense>;
  return (
    <div className="isolate min-h-dvh lg:grid lg:grid-cols-[14rem_minmax(0,1fr)]">
      <SkipLink />
      <aside className="sticky top-0 hidden h-dvh overflow-y-auto border-r border-rule lg:block">
        <Link href="/home" className="flex h-14 items-center border-b border-rule px-4"><Logo className="text-lg" /></Link>
        <SideNav unread={unread} />
      </aside>
      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-30 flex h-14 short:static items-center gap-2 border-b border-rule bg-paper px-3 sm:px-6">
          <Link href="/home" className="flex size-11 shrink-0 items-center justify-center lg:hidden" aria-label={`${BRAND.name} home`}><LogoMark /></Link>
          <CompanySearch className="max-w-md flex-1" />
          <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-3">
            <Suspense fallback={<span aria-hidden className="w-14 sm:w-36" />}><Allowance value={allowance} /></Suspense>
            <AccountMenu user={user} />
          </div>
        </header>
        <OfflineNotice />
        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-5xl flex-1 px-4 pt-6 pb-28 outline-none sm:px-6 lg:pb-12 short:pb-8">{children}</main>
      </div>
      <BottomNav unread={unread} unreadDot={<Suspense fallback={null}><UnreadDot count={unreadCount} /></Suspense>} />
    </div>
  );
}
