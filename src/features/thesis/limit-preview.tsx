'use client';
import { LimitChart } from '@/components/charts/limit-chart';
import type { CurrencyCode } from '@/lib/format';
import { plainDigits } from '@/lib/typed-number';
import { limitCurrency, parseThreshold, thresholdUnit, type DraftClaim, type Measure } from './measures';
import { ReasonFrame } from './reason-chart';
import { comparable, fits, reasonFigures, resultsOver, toLimit } from './reason-figures';

/** Past figures beside the limit being typed. The number and the line are the same value: move either one. */
export function LimitPreview({ claim, m, currency, onLimit }: { claim: DraftClaim; m: Measure; currency: CurrencyCode; onLimit: (typed: string) => void }) {
  const f = reasonFigures(m, claim.periodType);
  if (!f) return <p className="border-t border-rule-strong pt-3 text-sm text-ink-soft">We do not hold two {claim.periodType === 'ANNUAL' ? 'yearly' : 'quarterly'} figures for this measure, so there are no past {claim.periodType === 'ANNUAL' ? 'years' : 'quarters'} to try your limit on.</p>;
  const { scale } = thresholdUnit(m.unit, limitCurrency(m, claim.periodType, currency));
  const typed = parseThreshold(claim.threshold);
  const value = typed === null || !comparable(f, claim.ownText ? claim.text : '') ? null : Number((typed * scale).toPrecision(15));
  const results = value === null ? null : resultsOver(m, claim.periodType, claim.operator, value, f.periods);
  return (
    <ReasonFrame headingLevel={3} company="Past figures" f={f} periodType={claim.periodType} limit={value === null ? null : { operator: claim.operator, value }} results={results} would>
      {value !== null && fits(f, value) ? (
        <LimitChart label={`${f.series.name} against your limit`} periods={f.periods} series={f.series} unit={f.unit} currency={f.currency} height={220} summary={false}
          initial={toLimit(claim.operator, value)} value={value} min={Math.min(f.range.min, value)} max={Math.max(f.range.max, value)} step={f.range.step}
          onLimitChange={(v) => onLimit(plainDigits(Number((v / scale).toPrecision(12))))} />
      ) : undefined}
    </ReasonFrame>
  );
}
