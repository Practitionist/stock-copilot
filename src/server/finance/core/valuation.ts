/**
 * Valuation multiples at the latest delayed price, derived honestly from the
 * curated snapshot.
 *
 * Approach (applied identically to P/E, P/B and PEG):
 * - The snapshot stores P/E, P/B and PEG at the snapshot price, not EPS, book
 *   value per share or EPS growth. Each per-share input is recovered EXACTLY
 *   from that row: EPS = snapshotPrice / snapshotPE, BVPS = snapshotPrice /
 *   snapshotPB, EPS growth (%) = snapshotPE / snapshotPEG. No estimate enters.
 * - P/E = price / EPS and P/B = price / BVPS at the latest delayed price; PEG
 *   = that P/E / snapshot EPS growth. The field is labelled
 *   "derived: … (snapshot as of …)".
 * - If the per-share input cannot be recovered (missing, zero or non-finite
 *   snapshot ratio or price), or there is no quote, the snapshot ratio is kept
 *   unchanged and labelled "snapshot as of …".
 * - No clamping and no plausibility band. A stock split or bonus issue after
 *   the snapshot date would make the snapshot per-share figures stale; that
 *   needs a corporate-actions feed and is out of scope, which is why every
 *   derived value carries the snapshot date.
 *
 * Pure module so `node --test` can load it.
 */

export type ValuationMethod = 'derived-from-delayed-price' | 'snapshot';

export interface ValuationFieldProvenance {
  method: ValuationMethod;
  label: string;
  /** Snapshot date the per-share inputs come from (YYYY-MM-DD). */
  snapshotAsOf: string;
}

export interface ValuationBasis {
  peRatio: ValuationFieldProvenance;
  pbRatio: ValuationFieldProvenance;
  pegRatio: ValuationFieldProvenance;
}

export interface SnapshotValuationInput {
  /** Price the snapshot ratios were captured at. */
  price: number;
  peRatio: number;
  pbRatio: number;
  pegRatio: number;
  fundamentalsAsOf: string;
}

export interface DerivedValuation {
  peRatio: number;
  pbRatio: number;
  pegRatio: number;
  basis: ValuationBasis;
}

function usable(value: number | null | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value !== 0;
}

function round(value: number, decimals: number): number {
  const f = 10 ** decimals;
  return Math.round(value * f) / f;
}

export function snapshotLabel(asOf: string): string {
  return `snapshot as of ${asOf}`;
}

/** Snapshot EPS recovered exactly from the row, or null. */
export function snapshotEps(snapshot: Pick<SnapshotValuationInput, 'price' | 'peRatio'>): number | null {
  return usable(snapshot.price) && snapshot.price > 0 && usable(snapshot.peRatio)
    ? snapshot.price / snapshot.peRatio
    : null;
}

/** P/E, P/B and PEG at `latestPrice`; see the module comment for the rules. */
export function deriveValuationAtPrice(
  snapshot: SnapshotValuationInput,
  latestPrice: number | null
): DerivedValuation {
  const asOf = snapshot.fundamentalsAsOf;
  const keep = (): ValuationFieldProvenance => ({
    method: 'snapshot',
    label: snapshotLabel(asOf),
    snapshotAsOf: asOf,
  });
  const derived = (label: string): ValuationFieldProvenance => ({
    method: 'derived-from-delayed-price',
    label: `derived: ${label} (snapshot as of ${asOf})`,
    snapshotAsOf: asOf,
  });

  const hasPrice = usable(latestPrice) && latestPrice > 0;
  const seedPriceOk = usable(snapshot.price) && snapshot.price > 0;

  // P/E = price / EPS, EPS = snapshotPrice / snapshotPE
  const eps = snapshotEps(snapshot);
  const peDerived = hasPrice && eps !== null;
  const peRatio = peDerived ? round((latestPrice as number) / eps, 1) : snapshot.peRatio;

  // P/B = price / BVPS, BVPS = snapshotPrice / snapshotPB
  const bvps = seedPriceOk && usable(snapshot.pbRatio) ? snapshot.price / snapshot.pbRatio : null;
  const pbDerived = hasPrice && bvps !== null;
  const pbRatio = pbDerived ? round((latestPrice as number) / bvps, 2) : snapshot.pbRatio;

  // PEG = P/E / EPS growth, growth = snapshotPE / snapshotPEG (unrounded P/E)
  const growth =
    usable(snapshot.peRatio) && usable(snapshot.pegRatio)
      ? snapshot.peRatio / snapshot.pegRatio
      : null;
  const pegDerived = peDerived && growth !== null;
  const pegRatio = pegDerived
    ? round((latestPrice as number) / (eps as number) / (growth as number), 2)
    : snapshot.pegRatio;

  return {
    peRatio,
    pbRatio,
    pegRatio,
    basis: {
      peRatio: peDerived ? derived('delayed price ÷ snapshot EPS') : keep(),
      pbRatio: pbDerived ? derived('delayed price ÷ snapshot book value per share') : keep(),
      pegRatio: pegDerived ? derived('derived P/E ÷ snapshot EPS growth') : keep(),
    },
  };
}
