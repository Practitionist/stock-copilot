'use client';
import { useRef, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** Turns the visible table into a file, using the unrounded figure where the cell carries one. */
function toCsv(table: HTMLTableElement): string {
  const cell = (c: Element) => {
    const raw = c.getAttribute('data-raw') ?? c.textContent ?? '';
    // A leading = + @ would run as a formula in a spreadsheet. Plain numbers are safe.
    const safe = /^[=+@\t\r-]/.test(raw) && Number.isNaN(Number(raw)) ? `'${raw}` : raw;
    return `"${safe.replaceAll('"', '""')}"`;
  };
  return [...table.rows].map((r) => [...r.cells].map(cell).join(',')).join('\r\n');
}

export function ViewSwitch({ chart, table, source, fileName }: { chart: ReactNode; table: ReactNode; source: ReactNode; fileName: string }) {
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const ref = useRef<HTMLDivElement>(null);
  const download = () => {
    const el = ref.current?.querySelector('table');
    if (!el) return;
    const url = URL.createObjectURL(new Blob([`\ufeff${toCsv(el)}`], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = `${fileName}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const button = 'min-h-11 px-3 text-sm sm:min-h-8';
  return (
    <>
      {/* The room above the line belongs to the picture: a board pushes the line down with a margin of its own. */}
      <div hidden={view !== 'chart'} className="pb-3">{chart}</div>
      <div ref={ref} hidden={view !== 'table'} className="pb-3">{table}</div>
      <div className="flex items-start justify-between gap-x-4 border-t border-rule pt-1.5">
        <div className="min-w-0 grow basis-0 py-1.5 text-[13px] text-ink-faint sm:py-1">{source}</div>
        <div className="-mr-1 flex shrink-0 flex-wrap items-center justify-end">
          {view === 'table' ? <button type="button" onClick={download} className={cn(button, 'text-pen underline decoration-pen/40 underline-offset-4')}>Download CSV</button> : null}
          <div role="group" aria-label="Show as" className="flex">
            {(['chart', 'table'] as const).map((v) => (
              <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}
                className={cn(button, 'border-b-2 border-transparent text-ink-soft hover:text-ink', view === v && 'border-pen font-semibold text-ink')}>
                {v === 'chart' ? 'Chart' : 'Table'}
              </button>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
