'use client';
import { BRAND } from '@/lib/brand';
import './globals.css';

/** Replaces the root layout, so it brings its own document and styles. */
export default function GlobalError({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <html lang="en-IN">
      <body>
        <title>{`Something went wrong · ${BRAND.name}`}</title>
        <main role="alert" className="mx-auto max-w-xl px-4 py-16">
          <h1 className="text-3xl">Something went wrong</h1>
          <p className="mt-2 text-ink-soft">{BRAND.name} could not load. Please try again in a moment.</p>
          <button type="button" onClick={() => retry()} className="mt-6 min-h-11 rounded-md bg-pen px-4 font-semibold text-on-pen">Try again</button>
        </main>
      </body>
    </html>
  );
}
