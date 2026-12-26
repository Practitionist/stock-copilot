'use client';
import { useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
import { DropdownMenu, type MenuEntry } from '@/components/ui/dropdown-menu';
import { useToast } from '@/components/ui/toast';
import type { SessionUser } from '@/contracts';
import { authClient } from '@/lib/auth-client';

export function AccountMenu({ user, side }: { user: SessionUser; side?: 'bottom' | 'right' }) {
  const router = useRouter();
  const toast = useToast();
  const { theme, setTheme } = useTheme();

  const signOut = async () => {
    const { error } = await authClient.signOut();
    if (error) return void toast({ title: 'Could not sign you out', description: 'Check your connection and try again.', tone: 'error' });
    router.push('/login');
    router.refresh();
  };
  const themeItem = (value: string, label: string): MenuEntry => ({ label: `${label}${theme === value ? ' (on)' : ''}`, onSelect: () => setTheme(value) });
  const items: MenuEntry[] = [
    { type: 'label', label: user.email },
    { type: 'link', label: 'Settings', href: '/settings' },
    { type: 'link', label: 'Plan and billing', href: '/billing' },
    { type: 'link', label: 'Privacy centre', href: '/settings/privacy' },
    ...(user.role === 'investor' ? [] : [{ type: 'link', label: 'Admin', href: '/admin' } as const]),
    { type: 'separator' },
    themeItem('light', 'Light theme'), themeItem('dark', 'Dark theme'), themeItem('system', 'Match device'),
    { type: 'separator' },
    { label: 'Sign out', onSelect: () => void signOut() },
  ];
  return (
    <DropdownMenu
      items={items} side={side} landmark="Account" triggerLabel={`Account menu for ${user.name || user.email}`}
      triggerClassName="inline-flex size-11 shrink-0 items-center justify-center rounded-full border border-rule-strong font-semibold uppercase hover:bg-sunken sm:size-9"
      trigger={(user.name || user.email).trim().charAt(0)}
    />
  );
}
