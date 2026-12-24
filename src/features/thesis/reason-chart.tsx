import type { ReactNode } from 'react';
import { ChartFrame } from '@/components/charts/chart-frame';
import { LineArea } from '@/components/charts/line-area';
import type { Operator } from '@/server/thesis/check';
import type { PeriodType } from './measures';
import { farAway, fits, heldTitle, reasonTable, subtitleFor, toLimit, type ReasonFigures, type YearResult } from './reason-figures';

/** The chart of one measure in its frame. Without a limit it is only the figures. */
export function ReasonFrame({ company, f, periodType, limit, results, would, headingLevel = 4, children }: { company: string; f: ReasonFigures; periodType: PeriodType; limit: { operator: Operator; value: number } | null; results: readonly YearResult[] | null; /** True while a limit is being tried, not saved. */ would?: boolean; headingLevel?: 3 | 4; children?: ReactNode }) {
  const drawn = limit && fits(f, limit.value) ? toLimit(limit.operator, limit.value) : undefined;
  return (
    <ChartFrame headingLevel={headingLevel} className="border-t border-rule-strong"
      title={results ? heldTitle(results, periodType, would) : `${f.series.name} so far`} subtitle={subtitleFor(f, periodType)}
      source={f.source} table={reasonTable(`${company}, ${f.series.name}, ${periodType === 'ANNUAL' ? 'yearly' : 'quarterly'}`, f, results)}
      note={limit && !drawn ? farAway(f, limit.operator, limit.value) : undefined}>
      {children ?? <LineArea label={`${company}, ${f.series.name}${drawn ? ' against your limit' : ''}`} periods={f.periods} series={[f.series]} unit={f.unit} currency={f.currency} limit={drawn} height={220} />}
    </ChartFrame>
  );
}
