import { cn } from '@/lib/utils';

export function Skeleton({ className }: { className?: string }) {
  return <span aria-hidden className={cn('block h-4 w-full animate-pulse rounded-sm bg-rule/60', className)} />;
}
/** Announced once to screen readers, drawn as ruled lines. */
export function SkeletonText({ lines = 3, label = 'Loading', className }: { lines?: number; label?: string; className?: string }) {
  return (
    <div role="status" className={cn('space-y-3', className)}>
      <span className="sr-only">{label}</span>
      {Array.from({ length: lines }, (_, i) => <Skeleton key={i} className={i === lines - 1 ? 'w-2/3' : undefined} />)}
    </div>
  );
}
