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
 * Another broker's file should be added; a newer export from the same broker should replace. We do not store where a
 * holding came from, so this goes by the prices paid: two accounts almost never share an average price to the paisa.
 */
export function suggestMode(lots: ReadonlyMap<string, Lot>, held: Held): { mode: MergeMode; why: string } | null {
  const both = [...lots].flatMap(([id, lot]) => (held[id] ? [{ lot, old: held[id] }] : []));
  if (both.length === 0) return null;
  if (both.every(({ lot, old }) => same(lot.avgCost, old.avgCost) && same(lot.quantity, old.quantity))) return { mode: 'replace', why: 'These are the same quantities and prices you already hold, so this looks like the same file again. Replacing keeps them from being counted twice.' };
  const alike = both.filter(({ lot, old }) => same(lot.avgCost, old.avgCost)).length;
  if (alike * 2 >= both.length) return { mode: 'replace', why: `The average price is unchanged for ${alike} of the ${plural(both.length, 'company', 'companies')} you already hold, so this looks like a newer file from the same broker. Replacing keeps them from being counted twice.` };
  return { mode: 'add', why: `You already hold ${plural(both.length, 'company', 'companies')} in this file at other prices, as you would after adding a second broker.` };
}

/** Total paid per currency, from the holdings whose cost we know. A cost of zero means it was never given. */
export function investedByCurrency(holdings: readonly { quantity: number; avgCost: number; instrument: { currency: 'INR' | 'USD' } }[]): { totals: { currency: 'INR' | 'USD'; amount: number }[]; withoutCost: number } {
  const totals = (['INR', 'USD'] as const).flatMap((currency) => {
    const known = holdings.filter((h) => h.instrument.currency === currency && h.avgCost > 0);
    return known.length > 0 ? [{ currency, amount: known.reduce((sum, h) => sum + h.quantity * h.avgCost, 0) }] : [];
  });
  return { totals, withoutCost: holdings.filter((h) => h.avgCost <= 0).length };
}
