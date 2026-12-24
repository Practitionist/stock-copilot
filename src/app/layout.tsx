import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import { Schibsted_Grotesk, Source_Sans_3 } from 'next/font/google';
import type { ReactNode } from 'react';
import { BRAND } from '@/lib/brand';
import { siteUrl } from '@/lib/site-url';
import { RouteFocus } from '@/components/shell/route-focus';
import { LoadGuard } from '@/components/shell/load-guard';
import { ThemeProvider } from '@/components/shell/theme-provider';
import { ToastProvider } from '@/components/ui/toast';
import './globals.css';

// The stand-ins shown while these load are in globals.css. The automatic ones have one weight and no Android font, and moved the page.
const heading = Schibsted_Grotesk({ subsets: ['latin', 'latin-ext'], variable: '--font-heading', display: 'swap', adjustFontFallback: false, fallback: ['Heading stand-in'] });
// latin-ext carries the rupee sign.
const body = Source_Sans_3({ subsets: ['latin', 'latin-ext'], variable: '--font-body', display: 'swap', adjustFontFallback: false, fallback: ['Body stand-in'] });

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: { default: `${BRAND.name}: ${BRAND.tagline.replace(/^The/, 'the').replace(/\.$/, '')}`, template: `%s · ${BRAND.name}` },
  description: BRAND.description,
  applicationName: BRAND.name,
};
export const viewport: Viewport = {
  width: 'device-width', initialScale: 1, viewportFit: 'cover',
  themeColor: [{ media: '(prefers-color-scheme: light)', color: '#ffffff' }, { media: '(prefers-color-scheme: dark)', color: '#0e1215' }],
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Set by src/proxy.ts. Without it the browser refuses our two inline scripts.
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  return (
    <html lang="en-IN" className={`${heading.variable} ${body.variable}`} suppressHydrationWarning>
      <head><LoadGuard nonce={nonce} /></head>
      <body>
        <ThemeProvider nonce={nonce}>
          <RouteFocus />
          <ToastProvider>{children}</ToastProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
