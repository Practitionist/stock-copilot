import { Skeleton } from '@/components/ui/skeleton';
import { BoardSkeleton } from '@/features/boards/board-skeleton';

/** Chat and board in outline, sent before anything is looked up. */
export default function Loading() {
  return (
    <div data-workspace="conversation" className="lg:grid lg:h-dvh lg:grid-cols-[minmax(20rem,32%)_minmax(0,1fr)] lg:overflow-hidden">
      <div aria-hidden className="space-y-4 border-rule p-4 lg:border-r"><Skeleton className="h-5 w-3/4" /><Skeleton className="ml-auto h-10 w-2/3 rounded-lg" /><Skeleton /><Skeleton className="w-4/5" /></div>
      <div className="bg-sunken max-lg:hidden"><BoardSkeleton words="Opening your board" /></div>
    </div>
  );
}
