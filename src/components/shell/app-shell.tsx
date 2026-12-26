import Link from 'next/link';
import { BRAND } from '@/lib/brand';
import { Suspense, type ReactNode } from 'react';
import { LogoMark } from '@/components/brand/logo';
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
  return n > 0 ? <><span aria-hidden className="absolute top-2 right-1/2 -mr-5 size-2 rounded-full bg-pen" /><span className="sr-only">, {n} unread</span></> : null;
}

/**
 * Signed-in frame. Renders <main>; screens must not add their own. On short screens (a phone on its side, or a zoomed
 * page) the bars scroll away. A screen that holds an element with `data-workspace` gets the room of the bar at the
 * top: "start" keeps the bar on phones, where the account is in it, and "conversation" fills the whole window.
 */
export function AppShell({ user, allowance, unreadCount, children }: AppShellProps) {
  const unread = <Suspense fallback={null}><UnreadBadge count={unreadCount} /></Suspense>;
  const unreadDot = <Suspense fallback={null}><UnreadDot count={unreadCount} /></Suspense>;
  return (
    <div className="isolate min-h-dvh lg:grid lg:grid-cols-[5.5rem_minmax(0,1fr)]">
      <SkipLink />
      {/* Early in the page for the keyboard. It is fixed to the bottom of a tall screen, and at the top of a low one, where it scrolls away. */}
      <BottomNav unread={unread} unreadDot={unreadDot} />
      <aside aria-label="Side bar" className="sticky top-0 hidden h-dvh flex-col items-stretch gap-4 overflow-y-auto border-r border-rule px-1.5 py-3 lg:flex">
        <Link href="/ask" aria-label={`${BRAND.name}, start`} className="flex min-h-11 items-center justify-center rounded-lg hover:bg-sunken"><LogoMark /></Link>
        <SideNav unread={unread} unreadDot={unreadDot} />
        <div className="mt-auto flex justify-center"><AccountMenu user={user} side="right" /></div>
      </aside>
      <div className="group/frame flex min-w-0 flex-col">
        <header className="sticky top-0 z-30 flex h-14 short:static items-center gap-2 border-b border-rule bg-paper px-3 group-has-[[data-workspace]]/frame:lg:hidden group-has-[[data-workspace=conversation]]/frame:hidden sm:px-6">
          <Link href="/ask" className="flex size-11 shrink-0 items-center justify-center lg:hidden" aria-label={`${BRAND.name}, start`}><LogoMark /></Link>
          <div className="max-w-md flex-1 group-has-[[data-workspace]]/frame:hidden"><CompanySearch /></div>
          <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-3">
            <Suspense fallback={<span aria-hidden className="w-14 sm:w-36" />}><Allowance value={allowance} /></Suspense>
            <div className="lg:hidden"><AccountMenu user={user} /></div>
          </div>
        </header>
        <OfflineNotice />
        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-5xl flex-1 px-4 pt-6 pb-28 outline-none has-[[data-workspace=conversation]]:max-w-none has-[[data-workspace=conversation]]:p-0 sm:px-6 lg:pb-12 short:pb-8">{children}</main>
      </div>
    </div>
  );
}
