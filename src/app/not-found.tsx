import Link from 'next/link';
import { Logo } from '@/components/brand/logo';
import { LinkButton } from '@/components/ui/button';

export default function NotFound() {
  return (
    <main className="mx-auto max-w-xl px-4 py-16">
      <Link href="/" className="inline-flex min-h-11 items-center"><Logo /></Link>
      <h1 className="mt-10 border-t border-rule pt-8 text-3xl">We could not find that page</h1>
      <p className="mt-2 text-ink-soft">The link may be old, or you may not have access to what it points to.</p>
      <LinkButton href="/" className="mt-6">Go to the start page</LinkButton>
    </main>
  );
}
