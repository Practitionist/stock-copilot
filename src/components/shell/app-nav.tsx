'use client';
import { ChevronDown, Menu as MenuIcon } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { Sheet } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import { NavLink } from './nav-link';
import { MORE_NAV, PHONE_NAV, PRIMARY_NAV, type NavItem } from './nav-items';

const ROW = 'flex min-h-11 items-center gap-3 rounded-md px-3 text-ink-soft hover:bg-sunken hover:text-ink';
const ON = '!bg-pen-wash font-semibold !text-ink';

/** `unread` is the inbox count, drawn by AppShell once it is known. The links do not wait for it. */
function Row({ item, unread, onClick }: { item: NavItem; unread?: ReactNode; onClick?: () => void }) {
  const Icon = item.icon;
  return (
    <li>
      <NavLink href={item.href} exact={item.href === '/settings'} className={ROW} activeClassName={ON} onClick={onClick}>
        <Icon aria-hidden className="size-4.5 shrink-0" />{item.label}
        {item.href === '/inbox' ? unread : null}
      </NavLink>
    </li>
  );
}

export function SideNav({ unread }: { unread: ReactNode }) {
  const path = usePathname();
  const inMore = MORE_NAV.some((i) => path === i.href || path.startsWith(`${i.href}/`));
  const [open, setOpen] = useState(inMore);
  return (
    <nav aria-label="Main" className="px-2 py-3 text-[15px]">
      <ul className="space-y-0.5">
        {PRIMARY_NAV.map((i) => <Row key={i.href} item={i} unread={unread} />)}
        <li>
          <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={cn(ROW, 'w-full')}>
            <ChevronDown aria-hidden className={cn('size-4.5 transition-transform', open && 'rotate-180')} />More
          </button>
          {open ? <ul className="space-y-0.5">{MORE_NAV.map((i) => <Row key={i.href} item={i} />)}</ul> : null}
        </li>
      </ul>
    </nav>
  );
}

const TAB = 'relative flex min-h-14 w-full flex-col items-center justify-center gap-0.5 border-t-2 border-transparent text-[13px] text-ink-soft';
const TAB_ON = '!border-pen font-semibold !text-ink';

export function BottomNav({ unread, unreadDot }: { unread: ReactNode; unreadDot: ReactNode }) {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  const rest = [...PRIMARY_NAV.slice(PHONE_NAV.length), ...MORE_NAV];
  const inMore = rest.some((i) => path === i.href || path.startsWith(`${i.href}/`));
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 border-t border-rule bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden short:static">
      <ul className="grid grid-cols-5">
        {PHONE_NAV.map((item) => (
          <li key={item.href}>
            <NavLink href={item.href} className={TAB} activeClassName={TAB_ON}><item.icon aria-hidden className="size-5" />{item.label}</NavLink>
          </li>
        ))}
        <li>
          <Sheet
            side="bottom" title="More" open={open} onOpenChange={setOpen}
            trigger={
              <button type="button" className={cn(TAB, inMore && TAB_ON)}>
                <MenuIcon aria-hidden className="size-5" />More
                {unreadDot}
              </button>
            }
          >
            <ul className="space-y-0.5">{rest.map((i) => <Row key={i.href} item={i} unread={unread} onClick={() => setOpen(false)} />)}</ul>
          </Sheet>
        </li>
      </ul>
    </nav>
  );
}
