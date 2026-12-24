/** Shapes of the blocks to come. Drawn while figures are on their way, never as a picture of figures. */
export function BoardSkeleton({ words }: { words: string }) {
  const bar = 'rounded-md bg-sunken motion-safe:animate-pulse';
  return (
    <div className="@container p-4 sm:p-6">
      <p role="status" className="mb-4 text-sm text-ink-soft">{words}</p>
      <div aria-hidden className="grid grid-cols-1 gap-4 @3xl:grid-cols-2">
        <div className="panel grid grid-cols-2 gap-5 p-5 @3xl:col-span-2 @3xl:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="space-y-2"><div className={`${bar} h-3 w-2/3`} /><div className={`${bar} h-6 w-1/2`} /></div>)}</div>
        {[0, 1].map((i) => <div key={i} className="panel p-5"><div className={`${bar} h-4 w-1/2`} /><div className={`${bar} mt-5 h-48`} /></div>)}
      </div>
    </div>
  );
}
