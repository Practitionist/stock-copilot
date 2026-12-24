import { LinkButton } from '@/components/ui/button';
import { BRAND } from '@/lib/brand';

/** One page for a link that never existed, was switched off or has ended. It does not say which. */
export default function SharedBoardGone() {
  return (
    <div className="mx-auto max-w-prose py-12">
      <h1 className="text-3xl">This link does not open a board</h1>
      <p className="mt-3 text-ink-soft">It may have been switched off, it may have ended, or part of the address is missing. Ask the person who sent it for a new one.</p>
      <p className="mt-6"><LinkButton href="/" variant="secondary">See what {BRAND.name} does</LinkButton></p>
    </div>
  );
}
