import type { Period } from '../../components/charts/types.ts';
import { formatPercent } from '../../lib/format.ts';
import { move, moved } from '../company/findings.ts';

/** The sentence over each company on the front page. Worked out from the figures on the chart under it, whichever way they point. */
type Values = readonly (number | null)[];
const possessive = (name: string) => (/s$/i.test(name) ? `${name}’` : `${name}’s`).replace(/’s’$/, '’s');
const pct = (v: number) => formatPercent(v);

export function depositStory({ name, total, share, periods }: { name: string; total: Values; share: Values; periods: readonly Period[] }): string | null {
  const [t, s] = [move(total, periods), move(share, periods)];
  if (t?.pct == null || !s || s.since !== t.since) return null;
  const change = s.to - s.from;
  return `${possessive(name)} deposits ${moved(t.pct)} since ${t.since}. The share in low-cost accounts ${Math.abs(change) < 1 ? `stayed near ${pct(s.to)}` : `${change < 0 ? 'fell' : 'rose'} from ${pct(s.from)} to ${pct(s.to)}`}.`;
}
export function salesStory({ name, revenue, profit, periods }: { name: string; revenue: Values; profit: Values; periods: readonly Period[] }): string | null {
  const [r, p] = [move(revenue, periods), move(profit, periods)];
  if (r?.pct == null || p?.pct == null || p.since !== r.since || p.to < 0) return null;
  return `${possessive(name)} sales ${moved(r.pct)} since ${r.since}. Its net profit ${moved(p.pct)}.`;
}
export function marginStory({ name, margin, label, periods }: { name: string; margin: Values; label: string; periods: readonly Period[] }): string | null {
  const m = move(margin, periods);
  if (!m) return null;
  const change = m.to - m.from;
  return Math.abs(change) < 1 ? `${name} keeps about as much of each sale as in ${m.since}: its ${label} is ${pct(m.to)}.`
    : `${name} keeps ${change > 0 ? 'more' : 'less'} of each sale than in ${m.since}: its ${label} ${change > 0 ? 'rose' : 'fell'} from ${pct(m.from)} to ${pct(m.to)}.`;
}

export interface Reason { label: string; limit: number; holds: 'above' | 'below'; values: Values; unit: 'percent' | 'ratio' }
export type Mark = 'holds' | 'broken' | 'none';
export const markOf = (v: number | null | undefined, r: Pick<Reason, 'limit' | 'holds'>): Mark => (v == null ? 'none' : (r.holds === 'above' ? v >= r.limit : v <= r.limit) ? 'holds' : 'broken');
export interface Told { reason: Reason; at: number; value: number; to: 'holds' | 'broken' }
/** Every time a reason changed state, newest first. This is what a tracked thesis would have reported. */
export function changes(reasons: readonly Reason[]): Told[] {
  return reasons.flatMap((reason) => {
    const out: Told[] = [];
    let last: Mark = 'none';
    reason.values.forEach((v, at) => {
      const now = markOf(v, reason);
      if (now !== 'none' && last !== 'none' && now !== last) out.push({ reason, at, value: v!, to: now });
      if (now !== 'none') last = now;
    });
    return out;
  }).sort((a, b) => b.at - a.at);
}
