'use client';
import { Popover } from '@base-ui/react/popover';
import { Ellipsis } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { Sheet } from '@/components/ui/sheet';
import { popupBase, popupMotion } from '@/components/ui/styles';
import { cn } from '@/lib/utils';
import { NavLink } from './nav-link';
import { MORE_NAV, PHONE_NAV, PRIMARY_NAV, type NavItem } from './nav-items';

const inside = (path: string, items: readonly NavItem[]) => items.some((i) => path === i.href || path.startsWith(`${i.href}/`));

/** `unread` is the inbox count, drawn by AppShell once it is known. The links do not wait for it. */
function Row({ item, unread, onClick, className }: { item: NavItem; unread: ReactNode; onClick: () => void; className?: string }) {
  const Icon = item.icon;
  return (
    <li className={className}>
      <NavLink href={item.href} exact={item.href === '/settings'} onClick={onClick} className="flex min-h-11 items-center gap-3 rounded-md px-3 text-ink-soft hover:bg-sunken hover:text-ink sm:min-h-10" activeClassName="!bg-pen-wash font-semibold !text-ink">
        <Icon aria-hidden className="size-4.5 shrink-0" />{item.label}
        {item.href === '/inbox' ? unread : null}
      </NavLink>
    </li>
  );
}

const RAIL = 'relative flex min-h-15 short:min-h-11 short:gap-0 w-full flex-col items-center justify-center gap-1 rounded-lg text-[13px] leading-4 text-ink-soft hover:bg-sunken hover:text-ink';
const RAIL_ON = '!bg-pen-wash font-semibold !text-pen';

/** What "More" holds, for someone who cannot see it before opening it. `narrow` is only there on a narrow screen. */
function Holds({ id, items, narrow = [] }: { id: string; items: readonly NavItem[]; narrow?: readonly NavItem[] }) {
  const names = (list: readonly NavItem[]) => list.map((i) => i.label).join(', ');
  return <span id={id} className="sr-only">{narrow.length ? <span className="sm:hidden">{names(narrow)}, </span> : null}{names(items)}</span>;
}

/** A slim column of icons, each with its name: an icon alone has to be learned. */
export function SideNav({ unread, unreadDot }: { unread: ReactNode; unreadDot: ReactNode }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  return (
    <nav aria-label="Main">
      <ul className="space-y-1">
        {PRIMARY_NAV.map(({ href, label, icon: Icon }) => <li key={href}><NavLink href={href} className={RAIL} activeClassName={RAIL_ON}><Icon aria-hidden className="size-5 short:hidden" />{label}</NavLink></li>)}
        <li>
          <Popover.Root open={open} onOpenChange={setOpen}>
            <Popover.Trigger aria-describedby="more-side" className={cn(RAIL, inside(path, MORE_NAV) && RAIL_ON, open && 'bg-sunken')}><Ellipsis aria-hidden className="size-5 short:hidden" />More{unreadDot}</Popover.Trigger>
            <Popover.Portal>
              <Popover.Positioner side="right" align="start" sideOffset={8} collisionPadding={12} className="z-50">
                <Popover.Popup className={cn(popupBase, popupMotion, 'w-60 p-1.5')} aria-label="More">
                  <ul>{MORE_NAV.map((i) => <Row key={i.href} item={i} unread={unread} onClick={() => setOpen(false)} />)}</ul>
                </Popover.Popup>
              </Popover.Positioner>
            </Popover.Portal>
          </Popover.Root>
          <Holds id="more-side" items={MORE_NAV} />
        </li>
      </ul>
    </nav>
  );
}

const TAB = 'relative flex min-h-14 w-full flex-col items-center justify-center gap-0.5 text-[13px] text-ink-soft';
const TAB_ON = 'font-semibold !text-pen';

export function BottomNav({ unread, unreadDot }: { unread: ReactNode; unreadDot: ReactNode }) {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  /** In the bar itself from 640 px, where there is room for them; under More on a narrower screen. */
  const extra = PRIMARY_NAV.slice(PHONE_NAV.length);
  const rest = [...extra, ...MORE_NAV];
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 border-t border-rule bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden short:static short:border-t-0 short:border-b">
      <ul className="grid grid-cols-5 sm:grid-cols-6">
        {PRIMARY_NAV.map((item) => (
          <li key={item.href} className={extra.includes(item) ? 'hidden sm:block' : undefined}>
            <NavLink href={item.href} className={TAB} activeClassName={TAB_ON}><item.icon aria-hidden className="size-5" />{item.label}</NavLink>
          </li>
        ))}
        <li>
          <Sheet
            side="bottom" title="More" open={open} onOpenChange={setOpen}
            trigger={<button type="button" aria-describedby="more-bar" className={cn(TAB, inside(path, MORE_NAV) && TAB_ON, inside(path, extra) && 'max-sm:font-semibold max-sm:!text-pen')}><Ellipsis aria-hidden className="size-5" />More{unreadDot}</button>}
          >
            <nav aria-label="More"><ul>{rest.map((i) => <Row key={i.href} item={i} unread={unread} onClick={() => setOpen(false)} className={extra.includes(i) ? 'sm:hidden' : undefined} />)}</ul></nav>
          </Sheet>
          <Holds id="more-bar" items={MORE_NAV} narrow={extra} />
        </li>
      </ul>
    </nav>
  );
}
