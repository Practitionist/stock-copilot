'use client';
import { redirect, usePathname, useSearchParams } from 'next/navigation';
import type { ReactNode } from 'react';

/** Sends people who have not finished setting up to /welcome, and remembers where they were going. */
export function OnboardingGate({ children }: { children: ReactNode }) {
  const path = usePathname();
  const query = useSearchParams().toString();
  if (path !== '/welcome') {
    const wanted = path + (query ? `?${query}` : '');
    redirect(path === '/ask' && !query ? '/welcome' : `/welcome?next=${encodeURIComponent(wanted)}`);
  }
  return children;
}
