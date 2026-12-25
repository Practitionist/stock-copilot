import Link from 'next/link';
import type { ReactNode } from 'react';
import { Logo } from '@/components/brand/logo';
import type { SessionUser } from '@/contracts';
import { AccountMenu } from './account-menu';
import { NavLink } from './nav-link';
import { SkipLink } from './skip-link';

const BUSINESS = [['/admin', 'Overview'], ['/admin/lenses', 'Guides'], ['/admin/test-questions', 'Test questions'], ['/admin/customers', 'Customers'], ['/admin/plans', 'Plans'], ['/admin/corrections', 'Corrections'], ['/admin/audit', 'Change log']] as const;
const STAFF = [['/admin/system', 'System'], ['/admin/runs', 'AI runs'], ['/admin/test-results', 'Test results'], ['/admin/jobs', 'Jobs'], ['/admin/audit', 'Change log']] as const;

/** Admin frame. Hiding links is not access control: every page and route checks the role itself. */
export function AdminShell({ user, children }: { user: SessionUser; children: ReactNode }) {
  const links = user.role === 'staff_engineer' ? STAFF : BUSINESS;
  return (
    <div className="isolate min-h-dvh">
      <SkipLink />
      <header className="border-b border-rule">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-2 sm:px-6">
          <Link href={links[0][0]} className="flex min-h-11 items-center"><Logo className="text-lg" /></Link>
          <span className="text-sm text-ink-faint">Admin</span>
          <div className="ml-auto flex items-center gap-2">
            <Link href="/ask" className="flex min-h-11 items-center px-2 text-sm whitespace-nowrap text-pen underline underline-offset-4">Back to app</Link>
            <AccountMenu user={user} />
          </div>
        </div>
        <nav aria-label="Admin" className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-2 sm:px-4">
          {links.map(([href, label]) => (
            <NavLink key={href} href={href} exact={href === '/admin'} className="flex min-h-11 shrink-0 items-center border-b-2 border-transparent px-2 text-ink-soft whitespace-nowrap hover:text-ink focus-visible:-outline-offset-2" activeClassName="!border-pen font-semibold !text-ink">{label}</NavLink>
          ))}
        </nav>
      </header>
      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-6xl px-4 py-6 pb-16 outline-none sm:px-6">{children}</main>
    </div>
  );
}
