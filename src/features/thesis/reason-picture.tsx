import type { ClaimView, InstrumentRef } from '@/contracts';
import { formatByUnit } from '@/lib/format';
import type { Operator } from '@/server/thesis/check';
import type { ReasonHistory } from './history';
import { ReasonFrame } from './reason-chart';
import { comparable, reasonFigures, resultsOver } from './reason-figures';
import { TryLimit, type TryLimitProps } from './try-limit';

/** The figures behind one number reason, against its saved limit. */
export async function ReasonPicture({ claim, instrument, history, edit }: { claim: ClaimView; instrument: InstrumentRef; history: Promise<ReasonHistory>; /** Left out for an archived thesis, which is not checked any more. */ edit: Pick<TryLimitProps, 'thesisId' | 'claims' | 'index'> | null }) {
  const measure = (await history).get(instrument.id)?.find((m) => m.key === claim.metricKey);
  if (!measure || claim.threshold === null || !claim.operator) return <p className="border-t border-rule-strong pt-3 text-ink-soft">We hold no figures for this yet, so there is nothing to draw. We will check it when they arrive.</p>;
  const periodType = claim.periodType ?? 'ANNUAL';
  const f = reasonFigures(measure, periodType);
  if (!f) {
    const only = measure.points.find((p) => p.periodType === periodType && p.value !== null);
    return <p className="border-t border-rule-strong pt-3 text-ink-soft">{only ? `We hold one usable figure so far${measure.unit === 'currency' ? '' : ` (${formatByUnit(only.value, measure.unit)})`}. A line appears here once there are two.` : 'None of the periods we hold has this figure, so there is nothing to draw.'}</p>;
  }
  const operator = claim.operator as Operator;
  // A limit written in another currency is not compared, in the check or here.
  const limit = comparable(f, claim.text) ? { operator, value: claim.threshold } : null;
  const results = limit ? resultsOver(measure, periodType, operator, limit.value, f.periods, claim.text) : null;
  const frame = <ReasonFrame company={instrument.name} f={f} periodType={periodType} limit={limit} results={results} />;
  // The browser needs only the readings, not where each came from.
  const light = { ...measure, points: measure.points.filter((p) => p.periodType === periodType) };
  return edit && limit ? <TryLimit {...edit} company={instrument.name} currency={instrument.currency} measure={light} figures={f}>{frame}</TryLimit> : frame;
}
