import type { CSSProperties } from 'react';
import type { CurrencyCode, UnitKind } from '@/lib/format';
import { amount } from './amount';
import { Axes, Gaps, leftGutter, UnitCaption, WIDE } from './axes';
import { GroupedBars } from './bar-series';
import { Explore } from './explore';
import { axisUnit, isNum, yScale } from './geometry/scale';
import { EndLabels, endLabels, Lines } from './line-area';
import { seriesColor, type Period, type Series } from './types';

export interface ComboProps {
  label: string;
  periods: readonly Period[];
  bars: readonly Series[];
  unit: UnitKind;
  line: Series;
  /** Leave out when the line is in the same unit as the bars. */
  lineUnit?: UnitKind;
  currency?: CurrencyCode;
  height?: number;
}
/**
 * Bars and a line. In the same unit they share one axis. In different units the line gets its own strip above the bars
 * with its own scale: two scales on one plot would suggest a link that depends only on how the axes were drawn.
 */
export function Combo({ label, periods, bars, unit, line, lineUnit = unit, currency = 'INR', height = 300 }: ComboProps) {
  const count = periods.length;
  const split = lineUnit !== unit;
  const strip = split ? Math.round(height * 0.3) : 0;
  const space = split ? 46 : 0;
  const barHeight = height - strip - space;
  const barValues = bars.flatMap((s) => s.values);
  const barScale = yScale(split ? barValues : [...barValues, ...line.values], barHeight, { zero: true });
  const lineAxisScale = split ? yScale(line.values, strip, { ticks: 2 }) : barScale;
  const barAxis = axisUnit(split ? barValues : [...barValues, ...line.values], unit, currency);
  const lineAxis = split ? axisUnit(line.values, lineUnit, currency) : barAxis;
  const drawn: Series = { ...line, color: line.color ?? 2 };
  const ends = split ? endLabels([drawn], lineAxisScale, lineAxis) : { labels: [], right: 0, rightSmall: 0 };
  const gutter = Math.max(leftGutter(barScale, barAxis), leftGutter(lineAxisScale, lineAxis));
  const keys = [...bars.map((s, i) => ({ name: s.name, color: seriesColor(s, i), shape: 'bar' as const })), { name: line.name, color: seriesColor(drawn, 1), shape: 'line' as const }];
  return (
    <Explore label={label} height={height} above={split ? 8 : 26} keys={keys}
      rows={periods.map((p, i) => ({
        label: p.label,
        cells: [...bars.map((s) => ({ text: amount(s.values[i], unit, currency), reason: isNum(s.values[i]) ? null : s.reasons?.[i] })), { text: amount(line.values[i], lineUnit, currency), reason: isNum(line.values[i]) ? null : line.reasons?.[i] }],
      }))}
      style={{ '--viz-left': `${gutter}px`, '--viz-right': `${ends.right}px`, '--viz-right-sm': `${ends.rightSmall}px` } as CSSProperties}>
      {split ? (
        <div className="absolute inset-x-0 top-0" style={{ height: strip }}>
          <Axes height={strip} scale={lineAxisScale} unit={lineAxis} />
          <Lines series={[drawn]} scale={lineAxisScale} count={count} height={strip} />
          <EndLabels labels={ends.labels} count={count} height={strip} />
        </div>
      ) : null}
      <div className="absolute inset-x-0 bottom-0" style={{ height: barHeight }}>
        <Gaps missing={periods.flatMap((_, i) => ([...bars, line].every((s) => !isNum(s.values[i])) ? [i] : []))} count={count} height={barHeight} />
        <Axes height={barHeight} scale={barScale} unit={barAxis} periods={periods} wideAt={WIDE - gutter - ends.right} />
        <GroupedBars series={bars} scale={barScale} unit={barAxis} count={count} labels={split} />
        {split ? null : <Lines series={[drawn]} scale={barScale} count={count} height={barHeight} />}
        <UnitCaption text={barAxis.caption} left={gutter} />
      </div>
    </Explore>
  );
}
