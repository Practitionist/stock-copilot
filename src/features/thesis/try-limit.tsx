'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { LimitChart } from '@/components/charts/limit-chart';
import { Button } from '@/components/ui/button';
import type { ThesisInput } from '@/contracts';
import { errorText, request } from '@/features/copilot/http';
import { formatByUnit } from '@/lib/format';
import { plainDigits } from '@/lib/typed-number';
import type { Operator } from '@/server/thesis/check';
import { conflictIn, limitCurrency, OPERATOR_WORDS, preview, thresholdUnit, toClaim, toDraft, type DraftClaim, type Measure, type PeriodType } from './measures';
import { ReasonFrame } from './reason-chart';
import { fits, resultsOver, toLimit, type ReasonFigures } from './reason-figures';

type Claims = ThesisInput['claims'];
type NumberClaim = Extract<Claims[number], { kind: 'METRIC' }>;
export interface TryLimitProps {
  thesisId: string; company: string; currency: 'INR' | 'USD';
  /** Every reason of the thesis, because the edit saves them together. */
  claims: Claims; index: number;
  measure: Measure; figures: ReasonFigures;
  /** The saved limit, drawn by the server. */
  children: ReactNode;
}

/** The saved limit until the person asks to try another one. Nothing is stored until they save, and that goes through the normal edit. */
export function TryLimit({ thesisId, company, currency: fallback, claims, index, measure, figures, children }: TryLimitProps) {
  const claim = claims[index] as NumberClaim;
  const operator = claim.operator as Operator;
  const periodType = claim.periodType as PeriodType;
  const start = fits(figures, claim.threshold) ? claim.threshold : (figures.range.min + figures.range.max) / 2;
  const [value, setValue] = useState<number | null>(null);
  const [conflicted, setConflicted] = useState<DraftClaim | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [said, setSaid] = useState('');
  const router = useRouter();
  const root = useRef<HTMLDivElement>(null);
  // Opening, closing and asking all replace the button that was pressed, so the keyboard is sent on to what replaced it.
  const focus = useRef<string | null>(null);
  useEffect(() => {
    if (!focus.current || busy) return;
    const target = root.current?.querySelector<HTMLElement>(focus.current);
    target?.focus({ preventScroll: true });
    // On a phone the bottom bar can cover a control that counts as in view.
    target?.scrollIntoView({ block: 'center' });
    focus.current = null;
  });

  if (value === null) {
    return (
      <div ref={root}>
        {children}
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
          <Button data-open variant="secondary" size="sm" onClick={() => { focus.current = '[aria-orientation=vertical]'; setSaid(''); setError(null); setValue(start); }}>Try another limit</Button>
          <p role="status" className="text-sm text-ink-soft empty:hidden">{said}</p>
        </div>
      </div>
    );
  }

  const unit = thresholdUnit(measure.unit, limitCurrency(measure, periodType, fallback));
  const show = (v: number) => formatByUnit(v, figures.unit, figures.currency);
  const min = Math.min(figures.range.min, value), max = Math.max(figures.range.max, value);
  const close = (message: string) => { focus.current = '[data-open]'; setValue(null); setConflicted(null); setSaid(message); };
  const draftAt = (v: number): DraftClaim => ({ ...toDraft(claim, [measure], fallback), threshold: plainDigits(Number((v / unit.scale).toPrecision(12))) });
  const save = async (draft: DraftClaim) => {
    setError(null);
    if (conflictIn(draft, measure)) { focus.current = '[data-conflict] button'; return setConflicted(draft); }
    const made = toClaim(draft, [measure], fallback);
    if ('error' in made) return setError(made.error);
    setBusy(true);
    try {
      await request(`/api/theses/${encodeURIComponent(thesisId)}`, { method: 'PATCH', body: { claims: claims.map((c, i) => (i === index ? made.claim : c)) } });
      router.refresh();
      close(`Saved and checked. Your limit is now ${show(value)}.`);
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };
  const results = resultsOver(measure, periodType, operator, value, figures.periods);
  const status = (v: number) => ({ HOLDS: 'INTACT', WEAKENING: 'WATCH', BROKEN: 'BROKEN', NO_DATA: 'NO_DATA' } as const)[preview(measure, periodType, operator, v).result];
  return (
    <div ref={root}>
      <ReasonFrame company={company} f={figures} periodType={periodType} limit={{ operator, value }} results={results} would>
        <LimitChart label={`${company}, ${figures.series.name} against the limit you are trying`} periods={figures.periods} series={figures.series} unit={figures.unit} currency={figures.currency} height={220}
          initial={{ ...toLimit(operator, start), label: 'Trying' }} value={value} min={min} max={max} step={figures.range.step} words={OPERATOR_WORDS[operator]} statusOf={status} onLimitChange={(v) => { setValue(v); setConflicted(null); }} />
      </ReasonFrame>
      {conflicted ? (
        <div data-conflict role="group" aria-label="Your sentence and the new limit differ" className="mt-3 border-l-2 border-warn pl-3 text-sm">
          <p className="font-semibold">{conflictIn(conflicted, measure)}</p>
          <p className="text-ink-soft">You wrote: &ldquo;{claim.text}&rdquo;</p>
          <div className="mt-1 flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => void save({ ...conflicted, ownText: false })}>Save with a sentence that matches</Button>
            <Button size="sm" variant="quiet" disabled={busy} onClick={() => void save({ ...conflicted, keepText: true })}>Save and keep my sentence</Button>
          </div>
        </div>
      ) : null}
      <p role="alert" className="mt-2 text-sm font-semibold text-down empty:hidden">{error}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button size="sm" pending={busy} disabled={busy || value === claim.threshold} onClick={() => void save(draftAt(value))}>Save {show(value)} as my limit</Button>
        <Button size="sm" variant="quiet" disabled={busy} onClick={() => close('Your saved limit has not changed.')}>Keep {show(claim.threshold)}</Button>
      </div>
    </div>
  );
}
