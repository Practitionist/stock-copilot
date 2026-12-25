import Link from 'next/link';
import { BRAND } from '@/lib/brand';
import type { ReactNode } from 'react';
import { Logo } from '@/components/brand/logo';
import { LinkButton } from '@/components/ui/button';
import type { SessionUser } from '@/contracts';
import { NavLink } from './nav-link';
import { SkipLink } from './skip-link';
import { ThemeToggle } from './theme-toggle';

const NAV = [{ href: '/companies', label: 'Companies' }, { href: '/methodology', label: 'Methodology' }, { href: '/pricing', label: 'Pricing' }];
const FOOTER = [
  { heading: 'Product', links: [['/companies', 'Companies'], ['/pricing', 'Pricing'], ['/methodology', 'Methodology'], ['/methodology/answers', 'How we check answers'], ['/corrections', 'Corrections']] },
  { heading: 'Legal', links: [['/legal/terms', 'Terms'], ['/legal/privacy', 'Privacy'], ['/legal/disclaimer', 'Disclaimer'], ['/legal/data-sources', 'Data sources'], ['/legal/grievance', 'Grievance']] },
] as const;

/** `unsure`: the person has a sign-in we could not check just now. "Open app" is right if it is good, and leads to sign-in if not. */
/** `notice`: one line above every page, about the whole site. */
export function PublicShell({ user, unsure = false, registrationNumber, notice, children }: { notice?: string; user?: SessionUser | null; unsure?: boolean; registrationNumber?: string | null; children: ReactNode }) {
  const account = (
    <>
      <ThemeToggle />
      {user || unsure ? <LinkButton href="/ask" variant="secondary" size="sm">Open app</LinkButton>
        : <LinkButton href="/login" variant="secondary" size="sm">Sign in</LinkButton>}
    </>
  );
  return (
    <div className="isolate flex min-h-dvh flex-col [--shell:64rem] has-[[data-wide]]:[--shell:76rem]">
      <SkipLink />
      <header className="border-b border-rule">
        {notice ? <p role="note" className="bg-warn-wash px-4 py-2 text-center text-sm">{notice}</p> : null}
        <div className="mx-auto flex max-w-(--shell) flex-wrap items-center gap-x-6 px-4 py-2 sm:px-6">
          <Link href="/" className="flex min-h-11 items-center"><Logo /></Link>
          {/* On a phone these sit beside the logo, on wider screens after the links. One of the two is always gone from the page, so Tab follows what is seen. */}
          <div className="ml-auto flex items-center gap-1 sm:hidden">{account}</div>
          <nav aria-label="Main" className="flex w-full gap-5 sm:ml-auto sm:w-auto">
            {NAV.map((n) => <NavLink key={n.href} href={n.href} className="flex min-h-11 items-center border-b-2 border-transparent text-ink-soft hover:text-ink" activeClassName="!border-pen !text-ink">{n.label}</NavLink>)}
          </nav>
          <div className="hidden items-center gap-1 sm:flex">{account}</div>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-(--shell) flex-1 px-4 py-8 outline-none sm:px-6 sm:py-12">{children}</main>
      <footer className="border-t border-rule">
        <div className="mx-auto grid max-w-(--shell) grid-cols-2 gap-8 px-4 py-8 sm:grid-cols-[1fr_auto_auto] sm:px-6">
          <div className="col-span-2 max-w-md text-sm text-ink-soft sm:col-span-1">
            <p className="font-semibold text-ink">A research tool, not advice</p>
            <p className="mt-1">
              {BRAND.name} is for research and education. It gives no recommendation to buy, sell or hold, no price targets and no position sizes.
              {registrationNumber ? ` SEBI Research Analyst registration ${registrationNumber}.` : ' It is not registered with SEBI as a research analyst or investment adviser.'}
            </p>
          </div>
          {FOOTER.map((group) => (
            <nav key={group.heading} aria-label={group.heading} className="text-sm">
              <p className="font-semibold">{group.heading}</p>
              <ul className="mt-1">
                {group.links.map(([href, label]) => <li key={href}><Link href={href} className="inline-flex min-h-11 items-center text-ink-soft hover:text-ink hover:underline sm:min-h-7">{label}</Link></li>)}
              </ul>
            </nav>
          ))}
        </div>
      </footer>
    </div>
  );
}
