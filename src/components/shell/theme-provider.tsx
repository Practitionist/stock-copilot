'use client';
import { ThemeProvider as NextThemes } from 'next-themes';
import type { ReactNode } from 'react';

export function ThemeProvider({ nonce, children }: { nonce?: string; children: ReactNode }) {
  // Until someone chooses, the site looks the way their device does. next-themes sets this before the first paint.
  return <NextThemes attribute="class" defaultTheme="system" enableSystem nonce={nonce} disableTransitionOnChange>{children}</NextThemes>;
}
