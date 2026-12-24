import type { Period } from '../../components/charts/types.ts';
import { formatMoney, formatPercent, type CurrencyCode } from '../../lib/format.ts';

/**
 * Chart titles that state what the figures show. Each is worked out from the values on the chart, so it is always about
 * what the reader can see. When the figures cannot support a statement, the title asks the question instead.
 */
type Values = readonly (number | null)[];
export interface Finding { title: string; detail?: string }
const isNum = (v: number | null | undefined): v is number => v != null && Number.isFinite(v);

export interface Move { from: number; to: number; since: string; /** Null when the start is not above zero, because a percentage of a loss means nothing. */ pct: number | null }
/** First known value to the newest period. No finding if the newest period has no value: an old change is not news. */
export function move(values: Values, periods: readonly Period[]): Move | null {
  const first = values.findIndex(isNum);
  const to = values.at(-1);
  if (first < 0 || first >= values.length - 1 || !isNum(to)) return null;
  const from = values[first]!;
  return { from, to, since: periods[first]!.short, pct: from > 0 ? ((to - from) / from) * 100 : null };
}
/** "rose 84%", "more than doubled", "fell 12%", "barely changed". */
export function moved(pct: number): string {
  if (Math.abs(pct) < 1) return 'barely changed';
  if (pct >= 200 && pct < 210) return 'tripled';
  return `${pct > 0 ? 'rose' : 'fell'} ${formatPercent(Math.abs(pct), { digits: 0 })}`;
}
/** How much bigger one has become against the other. Within 5% of each other counts as the same pace, however large both rises are. */
const pace = (a: number, b: number) => (1 + a / 100) / (1 + b / 100);

export function growth({ revenue, profit, periods, lender = false }: { revenue: Values; profit: Values; periods: readonly Period[]; lender?: boolean }): Finding {
  const [r, p] = [move(revenue, periods), move(profit, periods)];
  const what = lender ? 'Revenue' : 'Sales', were = lender ? 'was' : 'were', has = lender ? 'has' : 'have';
  if (r?.pct == null) return { title: `Are ${lender ? 'revenue' : 'sales'} and profit growing?` };
  if (!p || p.since !== r.since) return { title: `${what} ${moved(r.pct)} since ${r.since}` };
  if (p.to < 0) return { title: `${what} ${moved(r.pct)} since ${r.since}, and the latest period ended in a loss` };
  if (p.pct == null) return { title: `${what} ${moved(r.pct)} since ${r.since}, and a loss became a profit` };
  const detail = `Since ${r.since}, ${what.toLowerCase()} ${moved(r.pct)} and net profit ${moved(p.pct)}.`;
  if (r.pct < 0) return { title: `${what} ${were} higher in ${r.since}`, detail };
  if (p.pct < 0) return { title: `${what} ${has} grown since ${r.since}, but profit has not`, detail };
  if (pace(p.pct, r.pct) > 1.05) return { title: `Profit has grown faster than ${what.toLowerCase()} since ${r.since}`, detail };
  if (pace(r.pct, p.pct) > 1.05) return { title: `${what} ${has} grown faster than profit since ${r.since}`, detail };
  return { title: `Profit has kept pace with ${what.toLowerCase()} since ${r.since}`, detail };
}

export function margins({ name, margin, label, periods }: { name: string; margin: Values; /** "Operating margin" */ label: string; periods: readonly Period[] }): Finding {
  const m = move(margin, periods);
  if (!m) return { title: 'How much of each sale does it keep?' };
  const change = m.to - m.from;
  const detail = `${label}: ${formatPercent(m.to)}, from ${formatPercent(m.from)} in ${m.since}.`;
  if (Math.abs(change) < 1) return { title: `${name} keeps about as much of each sale as in ${m.since}`, detail };
  return { title: `${name} keeps ${change > 0 ? 'more' : 'less'} of each sale than in ${m.since}`, detail };
}

/** Compares the totals over the whole chart, because cash and profit rarely match in a single year. */
export function cash({ profit, ocf, unit }: { profit: Values; ocf: Values; unit: 'years' | 'quarters' }): Finding {
  const both = profit.flatMap((p, i) => (isNum(p) && isNum(ocf[i]) ? [[p, ocf[i]!] as const] : []));
  const [sumProfit, sumCash] = [both.reduce((a, [p]) => a + p, 0), both.reduce((a, [, c]) => a + c, 0)];
  if (both.length < 3 || sumProfit <= 0) return { title: 'Did profit arrive as cash?' };
  const share = (100 * sumCash) / sumProfit;
  const detail = `Over ${both.length} ${unit}, cash from operations came to ${formatPercent(share, { digits: 0 })} of net profit.`;
  return { title: share >= 95 ? 'Profit arrived as cash' : share >= 70 ? 'Most of the profit arrived as cash' : 'Much of the profit has not arrived as cash', detail };
}

export function flow({ revenue, profit, currency, lender = false }: { revenue: number | null; profit: number | null; currency: CurrencyCode; lender?: boolean }): Finding {
  if (!isNum(revenue) || revenue <= 0 || !isNum(profit)) return { title: 'Where did the money go?' };
  const kept = (100 * profit) / revenue;
  const money = (v: number) => formatMoney(v, currency, { digits: 0 });
  const of = `Of every ${money(100)} of ${lender ? 'revenue' : 'sales'}`;
  return Math.abs(kept) < 0.5 ? { title: `${of}, almost nothing was left as profit` } : { title: kept > 0 ? `${of}, ${money(Math.round(kept))} was left as profit` : `For every ${money(100)} of ${lender ? 'revenue' : 'sales'}, ${money(Math.round(-kept))} was lost` };
}

export function returns({ roce, roe, currency, quarterly = false }: { roce: number | null; roe: number | null; currency: CurrencyCode; quarterly?: boolean }): Finding {
  const money = (v: number) => formatMoney(v, currency, { digits: 0 });
  const over = quarterly ? 'over the last 12 months' : 'in the year';
  if (isNum(roce)) return { title: roce > 0 ? `Every ${money(100)} used in the business earned ${money(Math.round(roce))} ${over}` : 'The money used in the business did not earn a return', detail: 'ROCE is measured before interest and tax. ROE is what was left for shareholders.' };
  if (isNum(roe)) return { title: roe > 0 ? `Every ${money(100)} of shareholders’ money earned ${money(Math.round(roe))} ${over}` : 'Shareholders’ money did not earn a return' };
  return { title: 'What does the money in the business earn?' };
}

export function debt({ ratio, periods }: { ratio: Values; periods: readonly Period[] }): Finding {
  const d = move(ratio, periods);
  if (!d) return { title: 'How much does it owe?' };
  const change = d.to - d.from;
  const detail = `Borrowing is ${d.to.toFixed(2)} times shareholders’ money. In ${d.since} it was ${d.from.toFixed(2)} times.`;
  if (Math.abs(change) < 0.05) return { title: `Debt is about the same size against shareholders’ money as in ${d.since}`, detail };
  return { title: `Debt is ${change < 0 ? 'smaller' : 'larger'} against shareholders’ money than in ${d.since}`, detail };
}

/* Lenders */
export function interest({ earned, kept, currency }: { earned: number | null; kept: number | null; currency: CurrencyCode }): Finding {
  if (!isNum(earned) || earned <= 0 || !isNum(kept)) return { title: 'What is left after paying for its money?' };
  const money = (v: number) => formatMoney(v, currency, { digits: 0 });
  return { title: `The bank kept ${money(Math.round((100 * kept) / earned))} of every ${money(100)} it earned in interest`, detail: 'The rest was paid to depositors and lenders. What is left is called net interest income.' };
}
export function deposits({ total, lowCost, periods }: { total: Values; lowCost: Values; periods: readonly Period[] }): Finding {
  const [t, c] = [move(total, periods), move(lowCost, periods)];
  if (t?.pct == null) return { title: 'Where does the bank’s money come from?' };
  if (!c) return { title: `Deposits ${moved(t.pct)} since ${t.since}` };
  const change = c.to - c.from;
  const detail = `Low-cost accounts hold ${formatPercent(c.to)} of deposits, from ${formatPercent(c.from)} in ${c.since}.`;
  return { title: `Deposits ${moved(t.pct)} since ${t.since}${Math.abs(change) < 1 ? ', with the same low-cost share' : t.pct > 0 && change < 0 ? ', but the low-cost share fell' : change > 0 ? ', and the low-cost share rose' : ', and the low-cost share fell'}`, detail };
}
export function lending({ loans, deposits: held, currency }: { loans: number | null; deposits: number | null; currency: CurrencyCode }): Finding {
  if (!isNum(loans) || !isNum(held) || held <= 0) return { title: 'How much of its deposits does it lend?' };
  const money = (v: number) => formatMoney(v, currency, { digits: 0 });
  const share = Math.round((100 * loans) / held);
  return { title: `It lends ${money(share)} for every ${money(100)} it holds in deposits`, ...(share > 100 ? { detail: 'More than it holds in deposits. The difference comes from borrowing and shareholders’ money.' } : {}) };
}
export function badLoans(share: Values): Finding {
  const known = share.filter(isNum), now = share.at(-1);
  if (known.length < 2 || !isNum(now)) return { title: 'How many of its loans go bad?' };
  const [low, high] = [Math.min(...known), Math.max(...known)];
  const two = (v: number) => formatPercent(v, { digits: 2 });
  return { title: `${two(now)} of loans had stopped being repaid`, detail: now === high ? `The highest of the ${known.length} years shown. The lowest was ${two(low)}.` : now === low ? `The lowest of the ${known.length} years shown. The highest was ${two(high)}.` : `Between ${two(low)} and ${two(high)} over the ${known.length} years shown.` };
}
