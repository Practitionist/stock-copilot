'use client';
import { Moon, Sun } from 'lucide-react';
import { useTheme } from 'next-themes';
import { iconButton } from '@/components/ui/styles';
import { cn } from '@/lib/utils';
import { useHydrated } from './use-hydrated';

export function ThemeToggle({ className }: { className?: string }) {
  const { resolvedTheme, setTheme } = useTheme();
  const hydrated = useHydrated();
  const dark = hydrated && resolvedTheme === 'dark';
  return (
    <button type="button" className={cn(iconButton, className)} aria-label={dark ? 'Use light theme' : 'Use dark theme'} onClick={() => setTheme(dark ? 'light' : 'dark')}>
      {dark ? <Sun aria-hidden className="size-5" /> : <Moon aria-hidden className="size-5" />}
    </button>
  );
}
