import { METRIC_BY_KEY } from '../../contracts/metrics.ts';
import { displayValue } from '../ai/evidence/format.ts';
import { currencyInText, operatorWords, type Operator } from './check.ts';

/**
 * A changed limit is remembered in the trigger key of the first check against it, as `limit:<claim>:<from>:<to>`.
 * The exact numbers are kept, so nothing has to be read back out of a sentence.
 */
interface Limit { operator: string | null; threshold: number | null }
const isOperator = (v: string): v is Operator => v in operatorWords;

/** Null when only the sentence changed. */
export function limitNote(from: Limit & { id: string }, to: Limit): string | null {
  return from.operator === to.operator && from.threshold === to.threshold ? null : `limit:${from.id}:${from.operator}:${from.threshold}:${to.operator}:${to.threshold}`;
}

/** "Limit changed from 22% to 20%", or null when this check was not the first against a new limit. */
export function limitChangeIn(check: { claimId: string; triggerKey: string; metricKey: string | null; explanation: string; text: string }): string | null {
  const note = check.triggerKey.split(';').find((n) => n.startsWith(`limit:${check.claimId}:`));
  if (!note) return null;
  const [fromOp, from, toOp, to] = note.slice(`limit:${check.claimId}:`.length).split(':');
  const unit = METRIC_BY_KEY.get(check.metricKey ?? '')?.unit;
  const currency = currencyInText(check.explanation) ?? currencyInText(check.text) ?? undefined;
  // An amount whose currency we cannot name is better left out than shown bare.
  if (!unit || !isOperator(fromOp) || !isOperator(toOp) || (unit === 'currency' && !currency)) return 'Limit changed';
  const show = (v: string) => `${displayValue(Number(v), unit === 'days' || unit === 'count' ? 'count' : unit, currency)}${unit === 'days' ? ' days' : ''}`;
  return fromOp === toOp ? `Limit changed from ${show(from)} to ${show(to)}` : `Limit changed from ${operatorWords[fromOp]} ${show(from)} to ${operatorWords[toOp]} ${show(to)}`;
}
