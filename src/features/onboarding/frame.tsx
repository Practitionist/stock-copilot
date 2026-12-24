import type { ReactNode } from 'react';
import { Logo } from '@/components/brand/logo';
import { SkipLink } from '@/components/shell/skip-link';
import { ThemeToggle } from '@/components/shell/theme-toggle';
import { SignOutButton } from './sign-out-button';

/** Setting up shows no navigation: nothing else works until it is done, and it takes a minute. */
export function WelcomeFrame({ children }: { children: ReactNode }) {
  return (
    <div className="isolate flex min-h-dvh flex-col">
      <SkipLink />
      <header className="mx-auto flex w-full max-w-xl items-center justify-between px-4 pt-4">
        <Logo />
        <div className="flex items-center gap-1"><SignOutButton /><ThemeToggle /></div>
      </header>
      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-xl flex-1 px-4 py-8 outline-none">{children}</main>
    </div>
  );
}
