import { Skeleton } from '@/components/ui/skeleton';

/** The first screen in outline: a heading and the question box, where they will be. */
export default function Loading() {
  return (
    <div data-workspace="start" role="status" className="mx-auto max-w-3xl pt-2 sm:pt-10 lg:pt-16">
      <span className="sr-only">Opening</span>
      <Skeleton className="h-10 w-72" /><Skeleton className="mt-4 h-5 w-full max-w-md" />
      <div aria-hidden className="mt-7 h-36 rounded-xl border border-rule" />
    </div>
  );
}
