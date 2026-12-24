import type { CSSProperties } from 'react';
import { amount } from '@/components/charts/amount';
import { Axes, leftGutter, UnitCaption, WIDE } from '@/components/charts/axes';
import { ChartFrame } from '@/components/charts/chart-frame';
import { Explore } from '@/components/charts/explore';
import { axisUnit, isNum, yScale } from '@/components/charts/geometry/scale';
import { EndLabels, endLabels, Lines } from '@/components/charts/line-area';
import { cell } from '@/components/charts/tables';
import { seriesColor, type ChartTable, type Period, type Series } from '@/components/charts/types';
import type { ScenarioData, ScenarioMeasure } from '@/contracts';
import { formatPeriod } from '@/lib/format';

export const NOW = 'Carry on as now';
const HEIGHT = 160;
const period = (end: string): Period => { const month = formatPeriod(end); return { label: `Year to ${month}`, short: month.slice(-4) }; };

function scenarioTable(data: ScenarioData, m: ScenarioMeasure, yours: string, caption: string): ChartTable {
  const put = (v: number | null, why: string | null) => cell(v, m.unit, data.currency, why);
  const blank = { text: '' };
  return {
    caption, columns: ['Period', 'Reported', NOW, yours],
    rows: [
      ...data.reportedEnds.map((end, i) => ({ label: period(end).label, cells: [put(m.reported[i], m.why.reported), blank, blank] })),
      ...data.aheadEnds.map((end, i) => ({ label: period(end).label, cells: [blank, put(m.now[i], m.why.now), put(m.yours[i], m.why.yours)] })),
    ].reverse(),
  };
}

/** Reported years as a solid line, then both cases as broken lines, so nobody takes one for the other. */
export function ScenarioChart({ data, measure: m, name, yours, level }: { data: ScenarioData; measure: ScenarioMeasure; name: string; /** What the second case is called here. */ yours: string; /** For its title, which is only read out. */ level: 3 | 4 }) {
  const { currency } = data;
  const periods = [...data.reportedEnds, ...data.aheadEnds].map(period);
  const [past, count] = [data.reportedEnds.length, periods.length];
  const gap = (n: number) => Array<null>(n).fill(null);
  /** Each case starts from the last reported point, so the lines meet there. */
  const ahead = (values: readonly (number | null)[]) => [...gap(past - 1), m.reported.at(-1) ?? null, ...values];
  const changed = m.yours.some((v, i) => v !== m.now[i]);
  const all: Series[] = [
    { id: 'reported', name: 'Reported', color: 1, values: [...m.reported, ...gap(count - past)] },
    { id: 'now', name: NOW, color: 'mute', dashed: true, values: ahead(m.now) },
    ...(changed ? [{ id: 'yours', name: yours, color: 2 as const, dashed: true, values: ahead(m.yours) }] : []),
  ];
  const series = all.filter((s) => s.values.some(isNum));
  const values = series.flatMap((s) => s.values);
  const scale = yScale(values, HEIGHT);
  const axis = axisUnit([...values, ...scale.domain], m.unit, currency);
  const ends = endLabels(series, scale, axis);
  const gutter = leftGutter(scale, axis);
  const caption = [axis.caption, scale.zero == null ? `Scale starts at ${axis.tick(scale.domain[0])}` : null].filter(Boolean).join('. ') || null;
  const said = `${name}, ${m.label.toLowerCase()}: reported years, then ${data.aheadEnds.length} ${data.aheadEnds.length === 1 ? 'year' : 'years'} of assumptions`;
  const none = !isNum(m.now.at(-1)) && !isNum(m.yours.at(-1));
  return (
    <ChartFrame title={said} hideTitle headingLevel={level} className="rounded-none border-0 bg-transparent p-0 sm:p-0" table={scenarioTable(data, m, yours, said)} source={{ name: data.source.source, url: data.source.sourceUrl, asOf: data.reportedEnds.at(-1) }}
      empty={none ? m.why.yours ?? m.why.now : null} note={!isNum(m.now.at(-1)) && m.why.now ? `“${NOW}” is not shown. ${m.why.now}` : !isNum(m.yours.at(-1)) ? m.why.yours : undefined}>
      <Explore label={said} height={HEIGHT} highlight="line" above={caption ? 28 : 8} idleWord="last year shown"
        keys={series.map((s, i) => ({ name: s.name, color: seriesColor(s, i), shape: s.dashed ? 'dashed' as const : 'line' as const }))}
        rows={periods.map((p, i) => ({ label: p.label, cells: series.map((s) => ({ text: (s.id === 'reported') === (i < past) ? amount(s.values[i], m.unit, currency) : s.id === 'reported' ? 'Not yet' : '' })) }))}
        style={{ '--viz-left': `${gutter}px`, '--viz-right': `${ends.right}px`, '--viz-right-sm': `${ends.rightSmall}px` } as CSSProperties}>
        <span className="absolute inset-y-0 right-0" style={{ left: `${(past / count) * 100}%`, background: 'var(--viz-focus)', opacity: 0.6 }} />
        <Axes height={HEIGHT} scale={scale} unit={axis} periods={periods} rules wideAt={WIDE - gutter - ends.right} />
        <Lines series={series} scale={scale} count={count} height={HEIGHT} />
        <EndLabels labels={ends.labels} count={count} height={HEIGHT} />
        <UnitCaption text={caption} left={gutter} />
      </Explore>
    </ChartFrame>
  );
}
