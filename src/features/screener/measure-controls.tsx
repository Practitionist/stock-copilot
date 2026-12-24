'use client';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field } from '@/components/ui/field';
import { Select } from '@/components/ui/select';
import { METRICS, METRIC_BY_KEY, type MetricGroup, type ScreenQuery } from '@/contracts';
import { canPlot, MAX_HEAT, type Look } from './look';
import { GROUP_LABEL } from './units';
import { hrefForQuery } from './url';

const groupsFor = (country: ScreenQuery['country']) => (Object.keys(GROUP_LABEL) as MetricGroup[]).map((group) => ({ group, metrics: METRICS.filter((m) => m.group === group && canPlot(m.key, country)) })).filter((g) => g.metrics.length > 0);

/** The columns of the heatmap. Measures being filtered on always stay. */
export function ChooseMeasures({ query, look, columns }: { query: ScreenQuery; look: Look; columns: readonly string[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const fixed = [...new Set(query.filters.map((f) => f.metricKey))];
  const [draft, setDraft] = useState({ from: columns.join(), chosen: [...columns] });
  // Back or a saved screen changed the columns: show what the page now has.
  if (draft.from !== columns.join()) setDraft({ from: columns.join(), chosen: [...columns] });
  const { chosen } = draft;
  const toggle = (key: string, on: boolean) => setDraft({ ...draft, chosen: on ? [...chosen, key] : chosen.filter((k) => k !== key) });
  return (
    <details className="border-b border-rule">
      <summary className="flex min-h-11 cursor-pointer items-center font-semibold">Measures shown: {columns.length}</summary>
      <p className="text-sm text-ink-soft" aria-live="polite">{chosen.length} of {MAX_HEAT} chosen. {fixed.length > 0 ? 'Measures you filter on always stay.' : ''}{query.country === 'ALL' ? ' Amounts need one market, because rupees and dollars do not share a scale.' : ''}</p>
      <div className="mt-2 grid max-h-72 gap-x-6 overflow-y-auto sm:grid-cols-2 lg:grid-cols-3">
        {groupsFor(query.country).map(({ group, metrics }) => (
          <fieldset key={group} className="mb-3 min-w-0">
            <legend className="text-sm font-semibold">{GROUP_LABEL[group]}</legend>
            {metrics.map((m) => <Checkbox key={m.key} label={m.label} checked={chosen.includes(m.key)} disabled={fixed.includes(m.key) || (!chosen.includes(m.key) && chosen.length >= MAX_HEAT)} onChange={(e) => toggle(m.key, e.target.checked)} />)}
          </fieldset>
        ))}
      </div>
      <Button size="sm" variant="secondary" className="my-3" pending={pending} disabled={chosen.length === 0} onClick={() => start(() => router.push(hrefForQuery({ ...query, page: 1 }, { ...look, measures: chosen }), { scroll: false }))}>Show these measures</Button>
    </details>
  );
}

/** The two measures of the scatter. A change shows at once and is one step in the browser's history. */
export function ChooseAxes({ query, look, x, y }: { query: ScreenQuery; look: Look; x: string; y: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const go = (next: { x: string; y: string }) => start(() => router.push(hrefForQuery(query, { ...look, ...next }), { scroll: false }));
  const pick = (name: 'x' | 'y', label: string, value: string, other: string) => (
    <Field label={label} className="min-w-0 flex-[1_1_14rem] sm:max-w-xs">
      <Select value={value} onChange={(e) => go({ x, y, [name]: e.target.value })}>
        {groupsFor(query.country).map(({ group, metrics }) => <optgroup key={group} label={GROUP_LABEL[group]}>{metrics.map((m) => <option key={m.key} value={m.key} disabled={m.key === other}>{m.label}</option>)}</optgroup>)}
      </Select>
    </Field>
  );
  return (
    <div>
      <div className="flex flex-wrap gap-x-6 gap-y-3">{pick('y', 'Upwards', y, x)}{pick('x', 'Across', x, y)}</div>
      <p role="status" className="sr-only">{pending ? 'Drawing the chart again' : `${METRIC_BY_KEY.get(y)!.label} against ${METRIC_BY_KEY.get(x)!.label}`}</p>
      {query.country === 'ALL' ? <p className="mt-1 text-sm text-ink-soft">Amounts such as revenue need one market, because rupees and dollars do not share a scale.</p> : null}
    </div>
  );
}
