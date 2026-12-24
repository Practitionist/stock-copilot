import Link from 'next/link';
import type { ReactNode } from 'react';
import { Logo } from '@/components/brand/logo';
import { SkipLink } from '@/components/shell/skip-link';
import { ThemeToggle } from '@/components/shell/theme-toggle';

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="isolate flex min-h-dvh flex-col">
      <SkipLink />
      <header className="mx-auto flex w-full max-w-md items-center justify-between px-4 pt-4">
        <Link href="/" className="flex min-h-11 items-center"><Logo /></Link>
        <ThemeToggle />
      </header>
      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-md flex-1 px-4 py-8 outline-none">{children}</main>
      <footer className="mx-auto w-full max-w-md border-t border-rule px-4 py-4 text-[13px] text-ink-faint">
        A research and education tool, not investment advice. <Link href="/legal/privacy" className="underline underline-offset-4">Privacy</Link> · <Link href="/legal/terms" className="underline underline-offset-4">Terms</Link>
      </footer>
    </div>
  );
}
