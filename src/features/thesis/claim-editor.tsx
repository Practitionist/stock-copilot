'use client';
import { Trash2 } from 'lucide-react';
import { StatusMark } from '@/components/data/status-mark';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { LengthNote } from '@/components/ui/length-note';
import { Select } from '@/components/ui/select';
import { currencyName, formatMetric, formatPeriod, type CurrencyCode } from '@/lib/format';
import { GROUPS } from '@/features/company/sections';
import { LimitPreview } from './limit-preview';
import { conflictIn, latestOf, limitCurrency, meaning, OPERATOR_WORDS, parseThreshold, preview, sentenceFor, startOperator, thresholdUnit, type DraftClaim, type Measure } from './measures';

const GROUP_ORDER = [...GROUPS, { group: 'valuation', title: 'Price' }] as const;

export const MAX_REASON = 300;

export function ClaimEditor({ n, claim, measures, currency, error, onChange, onRemove }: { n: number; claim: DraftClaim; measures: readonly Measure[]; currency: CurrencyCode; error?: string; onChange: (c: DraftClaim) => void; onRemove: () => void }) {
  const m = measures.find((x) => x.key === claim.metricKey);
  const set = (over: Partial<DraftClaim>) => onChange({ ...claim, keepText: false, ...over });
  const conflict = conflictIn(claim, m);
  const shownText = claim.ownText ? claim.text : m ? sentenceFor(claim, m, currency) : '';
  const measured = claim.kind === 'METRIC';
  const reported = limitCurrency(m, claim.periodType, currency);
  const unit = m ? thresholdUnit(m.unit, reported) : null;
  const name = `Reason ${n}`;
  return (
    <li className="py-5" data-reason={claim.key} data-mistake={error ? '' : undefined}>
      <fieldset>
        <legend className="sr-only">{name}</legend>
        <div className="mb-2 flex items-center justify-between gap-2">
          <p aria-hidden className="font-semibold">{name}</p>
          <Button variant="quiet" size="sm" onClick={onRemove} aria-label={`Remove reason ${n}`}><Trash2 aria-hidden className="size-4" />Remove</Button>
        </div>
        {measured ? (
          <div className="grid items-start gap-x-10 gap-y-4 lg:grid-cols-[minmax(0,21rem)_minmax(0,1fr)] lg:grid-rows-[auto_1fr]">
            <div className="grid min-w-0 gap-3 sm:grid-cols-2">
              <Field label="Measure" className="sm:col-span-2">
                <Select value={claim.metricKey} aria-invalid={error && !m ? true : undefined} onChange={(e) => set({ metricKey: e.target.value, operator: startOperator(e.target.value, claim.ownText ? claim.text : '') })} placeholder="Choose one">
                  {GROUP_ORDER.map((g) => {
                    const mine = measures.filter((x) => x.group === g.group);
                    return mine.length ? <optgroup key={g.group} label={g.title}>{mine.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</optgroup> : null;
                  })}
                </Select>
              </Field>
              <Field label="Should stay">
                <Select value={claim.operator} onChange={(e) => set({ operator: e.target.value as DraftClaim['operator'] })} options={(['GTE', 'LTE', 'GT', 'LT'] as const).map((o) => ({ value: o, label: OPERATOR_WORDS[o] }))} />
              </Field>
              <Field label={unit?.suffix ? `Your limit (${unit.suffix})` : 'Your limit'} error={error && m && !conflict ? error : null}>
                <Input inputMode="decimal" autoComplete="off" data-idle={m ? undefined : ''} value={claim.threshold} onChange={(e) => set({ threshold: e.target.value })} />
              </Field>
            </div>
            {/* Beside the limit on a wide screen, right under it on a phone. */}
            {m ? <div className="min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1"><LimitPreview claim={claim} m={m} currency={currency} onLimit={(threshold) => set({ threshold })} /></div> : null}
            <div className="min-w-0 space-y-3">
            {m?.unit === 'currency' && reported !== currency ? <p className="text-sm text-ink-soft">This company reports in {currencyName(reported)}, so your limit is in {currencyName(reported)} too.</p> : null}
            {m ? <Reading claim={claim} m={m} currency={reported} onPeriod={(periodType) => set({ periodType })} /> : error ? <p className="text-sm font-semibold text-down">{error}</p> : null}
            {conflict ? (
              <div className={`border-l-2 pl-3 text-sm ${error ? 'border-down' : 'border-warn'}`}>
                <p className="font-semibold">{conflict}</p>
                <p className="text-ink-soft">You wrote: &ldquo;{claim.text}&rdquo;</p>
                <div className="mt-1 flex flex-wrap gap-2">
                  <Button size="sm" variant="secondary" onClick={() => set({ ownText: false })}>Use a sentence that matches the limit</Button>
                  <Button size="sm" variant="quiet" onClick={() => set({ keepText: true })}>Keep both as they are</Button>
                </div>
              </div>
            ) : null}
            <details>
              <summary className="min-h-11 cursor-pointer py-3 text-sm text-pen sm:min-h-0 sm:py-1">Say it in your own words</summary>
              <Field label="How this reason reads" className="mt-1">
                <Input value={shownText} onChange={(e) => set({ text: e.target.value, ownText: true })} />
              </Field>
              <LengthNote length={shownText.trim().length} max={MAX_REASON} then="to save it" />
            </details>
            </div>
          </div>
        ) : (
          <div className="space-y-1">
            <Field label="In your words" hint="Checked by reading new filings. That needs AI answers to be on; until then it is marked as not checked." error={error}>
              <Input value={claim.text} onChange={(e) => set({ text: e.target.value, ownText: true })} placeholder="For example: it keeps opening stores in smaller cities" />
            </Field>
            <LengthNote length={claim.text.trim().length} max={MAX_REASON} then="to save it" />
            {measures.length > 0 ? <Button variant="quiet" size="sm" onClick={() => set({ kind: 'METRIC' })}>Use a number instead</Button> : null}
          </div>
        )}
      </fieldset>
    </li>
  );
}

/** The current figure beside the limit, and what today's check would say. */
function Reading({ claim, m, currency, onPeriod }: { claim: DraftClaim; m: Measure; currency: CurrencyCode; onPeriod: (p: DraftClaim['periodType']) => void }) {
  const latest = latestOf(m, claim.periodType);
  const typed = parseThreshold(claim.threshold);
  const result = typed === null ? null : preview(m, claim.periodType, claim.operator, typed * thresholdUnit(m.unit, currency).scale, claim.ownText ? claim.text : undefined);
  const says = meaning(claim, m, currency);
  const other = claim.periodType === 'ANNUAL' ? 'QUARTER' : 'ANNUAL';
  return (
    <div className="border-l-2 border-rule-strong pl-3 text-sm">
      <p className="text-ink-soft">{m.plain}.</p>
      {says ? <p className="mt-1 font-semibold" aria-live="polite">{says}</p> : null}
      <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
        {latest?.value != null
          ? says ? <span className="text-ink-soft">Figure for the {claim.periodType === 'ANNUAL' ? 'year' : 'quarter'} to {formatPeriod(latest.periodEnd)}</span> : <span>Now: <strong className="tabular">{formatMetric(latest, m.unit)}</strong> in the {claim.periodType === 'ANNUAL' ? 'year' : 'quarter'} to {formatPeriod(latest.periodEnd)}</span>
          : <span>Not available for this company{latest?.reason ? `: ${latest.reason}` : '.'} We will check it when we have the figure.</span>}
        {result && result.result !== 'NO_DATA' ? <StatusMark status={result.result} /> : null}
      </p>
      {result?.result === 'WEAKENING' ? <p className="mt-1 text-ink-soft">{result.explanation.split('. ').slice(2).join('. ')}</p> : null}
      {latestOf(m, other) ? <button type="button" onClick={() => onPeriod(other)} className="min-h-11 text-pen underline underline-offset-4 sm:min-h-8">Check {other === 'ANNUAL' ? 'yearly' : 'quarterly'} figures instead</button> : null}
    </div>
  );
}
