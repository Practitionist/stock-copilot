import type { CurrencyCode, UnitKind } from '@/lib/format';
import { cn } from '@/lib/utils';
import { amount } from './amount';
import { linePaths, real, yScale } from './geometry/scale';
import { colorVar, type ChartColor } from './types';

export interface SparklineProps {
  /** Oldest first. Null leaves a gap. */
  values: readonly (number | null)[];
  label: string;
  unit?: UnitKind;
  currency?: CurrencyCode;
  color?: ChartColor;
  height?: number;
  className?: string;
}
/** A trend the size of a word, with the latest value marked. Its name for screen readers gives the first and last figures. */
export function Sparkline({ values, label, unit = 'count', currency = 'INR', color = 1, height = 32, className }: SparklineProps) {
  const known = real(values);
  if (known.length < 2) return <span className={cn('text-[13px] text-ink-faint', className)}>Not enough history</span>;
  const inner = height - 12;
  const scale = yScale(values, inner, { ticks: 1 });
  // The axis is not shown, so use the exact range rather than rounded ends.
  const [min, max] = [Math.min(...known), Math.max(...known)];
  const y = (v: number) => (min === max ? scale.y(v) : inner - ((v - min) / (max - min)) * inner);
  const { line, points, alone } = linePaths(values, (i) => (i / (values.length - 1)) * 100, y);
  const last = points.at(-1);
  const summary = `${label}: from ${amount(known[0], unit, currency)} to ${amount(known.at(-1), unit, currency)} over ${values.length} periods${last ? '' : ', latest not available'}`;
  const stroke = colorVar(color);
  return (
    <span role="img" aria-label={summary} className={cn('relative inline-block w-24 align-middle', className)} style={{ height }}>
      <span className="absolute inset-x-1.5 inset-y-1.5">
        <svg viewBox={`0 0 100 ${inner}`} preserveAspectRatio="none" width="100%" height={inner} className="absolute inset-0 overflow-visible">
          <path d={line} fill="none" stroke={stroke} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        </svg>
        <svg width="100%" height={inner} className="absolute inset-0 overflow-visible">
          {alone.map((i) => <circle key={i} cx={`${points[i]!.x}%`} cy={points[i]!.y} r="1.75" fill={stroke} />)}
          {last ? <circle cx={`${last.x}%`} cy={last.y} r="4" fill={stroke} stroke="var(--viz-paper)" strokeWidth="1.5" /> : null}
        </svg>
      </span>
    </span>
  );
}
