import type { HoldingView, InstrumentRef, PortfolioView } from '../../contracts/index.ts';
import { partOf } from '../../lib/plural.ts';

/** Turns holdings and prices into the portfolio screen. Pure, and factual only: it never says what to do. */
export interface HoldingInput { id: string; instrument: InstrumentRef; quantity: number; avgCost: number; price: { close: number; date: string } | null; thesisStatus: string | null }
interface Input { id: string; name: string; baseCurrency: 'INR' | 'USD'; fx: { rate: number; asOf: string } | null; holdings: HoldingInput[] }

const list = (names: string[]) => (names.length <= 3 ? names.join(', ') : `${names.slice(0, 3).join(', ')} and ${names.length - 3} more`);
const pct = (n: number) => `${n.toFixed(1)}%`;

export function buildPortfolioView({ id, name, baseCurrency, fx, holdings }: Input): PortfolioView {
  const toBase = (value: number, currency: 'INR' | 'USD'): number | null =>
    currency === baseCurrency ? value : !fx || fx.rate <= 0 ? null : currency === 'USD' ? value * fx.rate : value / fx.rate;
  const valued = holdings.map((h) => {
    const value = h.price ? h.quantity * h.price.close : null;
    return { h, value, valueBase: value === null ? null : toBase(value, h.instrument.currency) };
  });
  const counted = valued.filter((v): v is typeof v & { valueBase: number } => v.valueBase !== null);
  const total = counted.reduce((sum, v) => sum + v.valueBase, 0);
  // Weights are shares of what we can value. Gaps below say what is left out.
  const weight = (v: number | null) => (v === null || total <= 0 ? null : (v / total) * 100);

  const views: HoldingView[] = valued.map(({ h, value, valueBase }) => ({
    id: h.id, instrument: h.instrument, quantity: h.quantity, avgCost: h.avgCost, price: h.price?.close ?? null, value, valueBase, weightPct: weight(valueBase),
    gainPct: h.price && h.avgCost > 0 ? (h.price.close / h.avgCost - 1) * 100 : null, hasThesis: h.thesisStatus !== null, thesisStatus: h.thesisStatus,
  })).sort((a, b) => (b.valueBase ?? -1) - (a.valueBase ?? -1) || a.instrument.name.localeCompare(b.instrument.name));

  const sectors = new Map<string, number>();
  for (const v of counted) { const s = v.h.instrument.sector ?? 'Sector not known'; sectors.set(s, (sectors.get(s) ?? 0) + v.valueBase); }
  const bySector = total > 0 ? [...sectors].map(([sector, value]) => ({ sector, weightPct: (value / total) * 100 })).sort((a, b) => b.weightPct - a.weightPct) : [];

  const convertible = holdings.some((h) => h.price && h.instrument.currency !== baseCurrency);
  return {
    id, name, baseCurrency, totalBase: counted.length > 0 ? total : null, pricedCount: counted.length, fxAsOf: convertible && fx ? fx.asOf : null,
    holdings: views, bySector, observations: observe(views, bySector, counted.length), dataGaps: gaps(valued, baseCurrency, fx),
  };
}

function observe(views: HoldingView[], bySector: PortfolioView['bySector'], counted: number): string[] {
  const out: string[] = [];
  const priced = views.filter((v) => v.weightPct !== null);
  const all = counted === views.length ? 'the portfolio' : 'the holdings we can value';
  if (priced.length >= 2) {
    out.push(`${priced[0].instrument.name} is the largest holding, at ${pct(priced[0].weightPct!)} of ${all}.`);
    if (priced.length > 3) out.push(`The three largest holdings make up ${pct(priced.slice(0, 3).reduce((s, v) => s + v.weightPct!, 0))} of ${all}.`);
    const known = bySector.find((s) => s.sector !== 'Sector not known');
    if (known) out.push(`${known.sector} is the largest sector, at ${pct(known.weightPct)} of ${all}.`);
  }
  if (views.length > 0) {
    const without = views.filter((v) => !v.hasThesis).length;
    out.push(without === 0 ? 'Every holding has a saved thesis.' : `${partOf(without, views.length, 'holding')} no saved thesis.`);
    const broken = views.filter((v) => v.thesisStatus === 'BROKEN').map((v) => v.instrument.name);
    if (broken.length > 0) out.push(`A saved thesis no longer holds for ${list(broken)}.`);
  }
  return out;
}

function gaps(valued: { h: HoldingInput; value: number | null; valueBase: number | null }[], base: string, fx: Input['fx']): string[] {
  const out: string[] = [];
  const unpriced = valued.filter((v) => v.value === null).map((v) => v.h.instrument.name);
  if (unpriced.length > 0) out.push(`No licensed price for ${list(unpriced)}, so ${unpriced.length === 1 ? 'it is' : 'they are'} not in the total or the weights.`);
  if (!fx && valued.some((v) => v.value !== null && v.valueBase === null)) out.push(`No USD to INR exchange rate is available, so holdings in other currencies are not in the ${base} total.`);
  const dates = [...new Set(valued.flatMap((v) => (v.h.price ? [v.h.price.date] : [])))].sort();
  if (dates.length > 1) out.push(`Closing prices are from different days, ${dates[0]} to ${dates.at(-1)}.`);
  return out;
}
