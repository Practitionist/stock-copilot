'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/** Link that marks itself as the current page. `exact` for section roots like /admin. */
export function NavLink({ href, exact, className, activeClassName, ...props }: Omit<ComponentProps<typeof Link>, 'href'> & { href: string; exact?: boolean; activeClassName?: string }) {
  const path = usePathname();
  const active = path === href || (!exact && href !== '/' && path.startsWith(`${href}/`));
  return <Link href={href} aria-current={active ? 'page' : undefined} className={cn(className, active && activeClassName)} {...props} />;
}
