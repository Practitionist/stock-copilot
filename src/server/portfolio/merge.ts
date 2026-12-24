import { plural } from '../../lib/plural.ts';

/** What happens when something is added that the portfolio already holds. Pure: the screens and the server share it. */
export type MergeMode = 'add' | 'replace';
export interface Lot { quantity: number; avgCost: number }
/** Current holdings by company id. */
export type Held = Record<string, Lot>;

/** Two lots of one share at their weighted average cost, to the six decimals we store. */
export function together(a: Lot, b: Lot): Lot {
  const quantity = a.quantity + b.quantity;
  return { quantity: Number(quantity.toFixed(6)), avgCost: Number(((a.quantity * a.avgCost + b.quantity * b.avgCost) / quantity).toFixed(6)) };
}
export const merged = (held: Lot, lot: Lot, mode: MergeMode): Lot => (mode === 'add' ? together(held, lot) : lot);

/** Several lines for one company (several lots) count as one. */
export function lotsByCompany(lines: readonly { id: string; lot: Lot }[]): Map<string, Lot> {
  const out = new Map<string, Lot>();
  for (const { id, lot } of lines) { const before = out.get(id); out.set(id, before ? together(before, lot) : lot); }
  return out;
}

const same = (a: number, b: number) => Math.abs(a - b) <= Math.max(0.005, Math.abs(b) * 1e-6);
/**
 * True when what is held is this lot plus another one, bought at a price a broker would print. That is what adding this
 * file to a second broker's left behind. Two unrelated lots leave a price with a long tail of decimals instead.
 */
function inside(lot: Lot, held: Lot): boolean {
  const rest = held.quantity - lot.quantity;
  if (rest <= 1e-6) return false;
  const price = (held.quantity * held.avgCost - lot.quantity * lot.avgCost) / rest;
  // The stored average is rounded to six decimals, and that error grows with the share taken away.
  return price > 0 && !same(price, held.avgCost) && Math.abs(price - Math.round(price * 100) / 100) <= Math.max(1e-6, (1e-6 * held.quantity) / rest);
}
/** An import can also leave alone what is held, and only bring in the companies that are new. */
export type ImportMode = MergeMode | 'keep';
export interface ImportHint { /** Set only when it changes nothing. Every other choice counts twice or drops something if it is wrong, so the person makes it. */ mode: ImportMode | null; why: string }
/**
 * What a file most likely is, next to what is held. We do not store where a holding came from, so this goes by the
 * prices paid: two accounts almost never share an average price to the paisa.
 */
export function importHint(lots: ReadonlyMap<string, Lot>, held: Held): ImportHint | null {
  const both = [...lots].flatMap(([id, lot]) => (held[id] ? [{ lot, old: held[id] }] : []));
  if (both.length === 0) return null;
  const of = (n: number) => `${n === both.length ? (n === 1 ? 'the company' : n === 2 ? 'both companies' : `all ${n} companies`) : `${n} of the ${plural(both.length, 'company', 'companies')}`} you already hold`;
  if (both.every(({ lot, old }) => same(lot.avgCost, old.avgCost) && same(lot.quantity, old.quantity))) return { mode: 'replace', why: 'These are the same quantities and prices you already hold, so this looks like the same file again. Replacing changes nothing. Adding would count them twice.' };
  const within = both.filter(({ lot, old }) => inside(lot, old)).length;
  if (within * 2 >= both.length) return { mode: null, why: `For ${of(within)}, your holding is exactly this file plus another purchase. It looks as if this file was already added to another broker’s. Adding would count it twice, and replacing would drop the other broker’s part. Leaving them as they are is likely right.` };
  const alike = both.filter(({ lot, old }) => same(lot.avgCost, old.avgCost)).length;
  if (alike * 2 >= both.length) return { mode: null, why: `The average price is unchanged for ${of(alike)}, so this looks like a newer file from the same broker. Then replacing is right, and adding would count them twice.` };
  return { mode: null, why: `You hold ${of(both.length).replace(' you already hold', '')} in this file at other prices. That happens with a second broker, where adding is right. It also happens with a newer file from a broker you have already added: then adding counts it twice, and replacing drops the other broker. To keep brokers apart, import each into its own portfolio.` };
}

/** Total paid per currency, from the holdings whose cost we know. A cost of zero means it was never given. */
export function investedByCurrency(holdings: readonly { quantity: number; avgCost: number; instrument: { currency: 'INR' | 'USD' } }[]): { totals: { currency: 'INR' | 'USD'; amount: number }[]; withoutCost: number } {
  const totals = (['INR', 'USD'] as const).flatMap((currency) => {
    const known = holdings.filter((h) => h.instrument.currency === currency && h.avgCost > 0);
    return known.length > 0 ? [{ currency, amount: known.reduce((sum, h) => sum + h.quantity * h.avgCost, 0) }] : [];
  });
  return { totals, withoutCost: holdings.filter((h) => h.avgCost <= 0).length };
}
