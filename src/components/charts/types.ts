import type { CurrencyCode, UnitKind } from '@/lib/format';

/** 1 to 7 name a series (keep one colour per thing everywhere); the words carry meaning. Yellow is not here: it is for sources. */
export type ChartColor = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 'up' | 'warn' | 'down' | 'ink' | 'mute';
export type { CurrencyCode, UnitKind };

export interface Period {
  /** Said in full in the readout and the table: "Year to Sep 2026". */
  label: string;
  /** On the axis: "2026". */
  short: string;
}
export interface Series {
  id: string;
  name: string;
  /** Oldest first, one per period. Null is "not available" and is drawn as a gap, never as zero. */
  values: readonly (number | null)[];
  color?: ChartColor;
  /** Why a value is missing, one per period. Shown in the readout and the table. */
  reasons?: readonly (string | null)[];
  /** Positions where the figure starts to be defined differently. The line stops and starts again there. */
  breaks?: readonly number[];
  /** Not reported: worked out from assumptions. Drawn with a broken line. */
  dashed?: boolean;
}
export interface ChartSource { name: string | null; url?: string | null; asOf?: string | null; /** The newest figure of each line, when there are several: they need not end at the same time or come from the same report. */ each?: readonly { name: string; end: string; source: string | null; url: string | null }[] }

export interface TableCell { text: string; raw?: number | string | null; reason?: string | null }
export interface ChartTable {
  caption: string;
  columns: readonly string[];
  rows: readonly { label: string; cells: readonly TableCell[] }[];
}
export const colorVar = (c: ChartColor): string => (typeof c === 'number' ? `var(--viz-${c})` : c === 'mute' ? 'var(--viz-mute)' : `var(--${c})`);
export const seriesColor = (s: { color?: ChartColor }, index: number): string => colorVar(s.color ?? (((index % 7) + 1) as ChartColor));
