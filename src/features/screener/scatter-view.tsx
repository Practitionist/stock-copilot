'use client';
import { usePathname, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { ChartFrame } from '@/components/charts/chart-frame';
import { Scatter } from '@/components/charts/scatter';
import { pointsTable, type Measure } from '@/components/charts/tables';
import { LinkButton, buttonClasses } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { compareHref, idsFromParam, MAX_COMPANIES } from '@/features/compare/url';
import { formatByUnit } from '@/lib/format';
import { cn } from '@/lib/utils';
import { setAside, type Spot } from './look';

/** Enough to see at once. The rest are a few typed letters away. */
const LISTED = 24;
const PICK = 'pick';

export function ScatterView({ points, x, y, groups, note }: { points: readonly Spot[]; x: Measure; y: Measure; groups?: { name: string }[]; note?: string }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const [find, setFind] = useState('');
  const [said, setSaid] = useState('');
  const known = new Map(points.map((p) => [p.id, p]));
  // In the address, so that Back from the comparison finds the same companies chosen. It needs no trip to the server.
  const picked = idsFromParam(params.get(PICK) ?? undefined).filter((id) => known.has(id));
  const toggle = (id: string) => {
    const on = picked.includes(id);
    if (!on && picked.length >= MAX_COMPANIES) return setSaid(`You can compare up to ${MAX_COMPANIES} companies. Take one out first.`);
    const next = on ? picked.filter((p) => p !== id) : [...picked, id];
    const address = new URLSearchParams(params.toString());
    if (next.length) address.set(PICK, next.join(',')); else address.delete(PICK);
    window.history.replaceState(null, '', `${pathname}?${address.toString()}`);
    setSaid(`${known.get(id)!.label} ${on ? 'taken out' : 'chosen'}. ${next.length} of ${MAX_COMPANIES} chosen.`);
  };
  const { near, far } = setAside(points);
  const placed = near.filter((p) => p.x !== null && p.y !== null);
  // Company size and the like span thousands of times; percentages and ratios do not.
  const xs = placed.map((p) => p.x!);
  const log = x.unit === 'currency' && xs.every((v) => v > 0) && Math.max(...xs) > Math.min(...xs) * 50;
  const wanted = find.trim().toLowerCase();
  const matching = points.filter((p) => !picked.includes(p.id) && p.label.toLowerCase().includes(wanted));
  return (
    <ChartFrame title={`${y.name} against ${x.name}`} subtitle="Latest yearly figures. Each dot is one company. Choose two to five to compare them." source={{ name: null }} note={note}
      table={pointsTable(`${y.name} against ${x.name}`, x, y, points)}>
      <Scatter label={`${y.name} against ${x.name}, one dot per company`} points={near} x={{ ...x, scale: log ? 'log' : 'linear' }} y={y} groups={groups} selected={picked} onToggle={toggle} height={400} />
      {far.length > 0 ? <p className="mt-2 text-sm text-ink-soft">Far outside this picture: {far.slice(0, 5).map((p) => `${p.label} (${formatByUnit(p.y, y.unit, y.currency)}, ${formatByUnit(p.x, x.unit, x.currency)})`).join('; ')}{far.length > 5 ? ` and ${far.length - 5} more, listed in the table` : ''}.</p> : null}
      <div className="mt-5 border-t border-rule pt-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p role="status" className="text-sm">{said || (picked.length ? `${picked.length} of ${MAX_COMPANIES} chosen.` : 'Pick dots above, or names below.')}</p>
          {picked.length >= 2 ? <LinkButton href={compareHref(picked)}>Compare {picked.length} companies</LinkButton> : <span aria-disabled="true" className={buttonClasses('primary', 'md', 'opacity-55')}>Compare</span>}
        </div>
        {points.length > LISTED ? <Field label="Find a company by name" className="mt-3 max-w-sm"><Input value={find} onChange={(e) => setFind(e.target.value)} autoComplete="off" /></Field> : null}
        <ul aria-label="Companies" className="mt-3 flex flex-wrap gap-2">
          {[...picked.map((id) => known.get(id)!), ...matching.slice(0, LISTED)].map((p) => {
            const on = picked.includes(p.id);
            return (
              <li key={p.id}>
                <button type="button" aria-pressed={on} onClick={() => toggle(p.id)} className={cn('min-h-11 rounded-md border px-3 text-left text-sm sm:min-h-8', on ? 'border-pen bg-pen-wash font-semibold text-pen' : 'border-rule-strong text-ink-soft hover:text-ink')}>{on ? <span aria-hidden>✓ </span> : null}{p.label}</button>
              </li>
            );
          })}
        </ul>
        {matching.length > LISTED ? <p className="mt-2 text-sm text-ink-soft">{matching.length - LISTED} more. Type a name to find one.</p> : wanted && matching.length === 0 ? <p className="mt-2 text-sm text-ink-soft">No company on this chart has that in its name.</p> : null}
      </div>
    </ChartFrame>
  );
}
