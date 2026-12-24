import type { HoldingView, PortfolioView } from '../../contracts/portfolio.ts';

/** How the holdings are spread. Pure and factual: shares of what is on the map, never a view on them. */
export type Basis = 'value' | 'cost';
export interface Slice { holding: HoldingView; sector: string; amount: number }
export interface HoldingsMap {
  currency: 'INR' | 'USD'; basis: Basis; slices: Slice[]; total: number;
  /** Set when other currencies were converted to draw them together. */
  fxAsOf: string | null;
  /** Holdings with no amount to size them by, such as shares that cost nothing. */
  left: HoldingView[];
}

const sector = (h: HoldingView) => h.instrument.sector ?? 'Sector not known';
function mapOf(holdings: readonly HoldingView[], currency: 'INR' | 'USD', basis: Basis, amount: (h: HoldingView) => number, fxAsOf: string | null = null): HoldingsMap {
  const slices = holdings.map((holding) => ({ holding, sector: sector(holding), amount: amount(holding) })).filter((s) => s.amount > 0).sort((a, b) => b.amount - a.amount);
  return { currency, basis, slices, total: slices.reduce((sum, s) => sum + s.amount, 0), fxAsOf, left: holdings.filter((h) => !(amount(h) > 0)) };
}

/**
 * One map when every holding has a price that can be put in one currency. Otherwise one per currency, sized by value
 * if all of that currency is priced and by cost if not. Rupees and dollars are never added without a real rate.
 */
export function holdingMaps(p: PortfolioView): HoldingsMap[] {
  if (p.holdings.length === 0) return [];
  if (p.holdings.every((h) => h.valueBase !== null)) return [mapOf(p.holdings, p.baseCurrency, 'value', (h) => h.valueBase!, p.fxAsOf)];
  return (['INR', 'USD'] as const).flatMap((currency) => {
    const own = p.holdings.filter((h) => h.instrument.currency === currency);
    if (own.length === 0) return [];
    return own.every((h) => h.value !== null) ? [mapOf(own, currency, 'value', (h) => h.value!)] : [mapOf(own, currency, 'cost', (h) => h.quantity * h.avgCost)];
  });
}

export interface Share { name: string; pct: number }
export function bySector(m: HoldingsMap): Share[] {
  const sums = new Map<string, number>();
  for (const s of m.slices) sums.set(s.sector, (sums.get(s.sector) ?? 0) + s.amount);
  return [...sums].map(([name, amount]) => ({ name, pct: (amount / m.total) * 100 })).sort((a, b) => b.pct - a.pct);
}
/** The largest `take` companies, and the rest as one line. */
export function byCompany(m: HoldingsMap, take = 8): Share[] {
  const all = m.slices.map((s) => ({ name: s.holding.instrument.name, pct: (s.amount / m.total) * 100 }));
  if (all.length <= take + 1) return all;
  const rest = all.slice(take);
  return [...all.slice(0, take), { name: `${rest.length} others together`, pct: rest.reduce((sum, s) => sum + s.pct, 0) }];
}
