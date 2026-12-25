import 'server-only';
import type { MetricPoint, MarketService } from '@/contracts';
import { keptMarket, type SharedMarket } from '@/server/market/kept';
import { newest } from '@/server/market/metrics';
import { mergersOf } from '@/server/market/providers/sec/india';
import { ownFigures, withOwn, type OwnFigures } from './private-figures';

/** Ratios a bank printed itself are public and stay beside what is worked out from a person's own report. Newest first. */
const withStated = (own: readonly MetricPoint[], shared: readonly MetricPoint[]): MetricPoint[] => { const stated = shared.filter((p) => p.stated), keys = new Set(stated.map((p) => p.key)); return stated.length ? [...stated, ...own.filter((p) => !keys.has(p.key))].sort((a, b) => b.periodEnd.localeCompare(a.periodEnd)) : [...own]; };

/**
 * Market data as one person sees it: the shared data, and for a company we have no accounts of, the figures they
 * confirmed from their own report. Made for one person and one request: only the shared part comes from what is kept.
 * Lists of companies, the company page and prices stay the shared ones: figures of one person never enter a ranking.
 */
export interface ViewerMarket extends SharedMarket { own(): Promise<ReadonlyMap<string, OwnFigures>> }

export function viewerMarket(viewerId: string | null, instrumentIds?: readonly string[], base: MarketService & Partial<SharedMarket> = keptMarket): ViewerMarket {
  let loaded: Promise<ReadonlyMap<string, OwnFigures>> | undefined;
  const own = () => (loaded ??= ownFigures(viewerId, instrumentIds));
  return {
    ...base, own,
    async getInstrument(id) { const [i, mine] = await Promise.all([base.getInstrument(id), own()]); return i && withOwn(i, mine); },
    async searchInstruments(q, opts) { const [found, mine] = await Promise.all([base.searchInstruments(q, opts), own()]); return found.map((i) => withOwn(i, mine)); },
    async getMetrics(id, keys, opts = {}) {
      const mine = (await own()).get(id);
      return mine ? newest(withStated(mine.points, await base.getMetrics(id, keys, opts)).filter((p) => (!keys || keys.includes(p.key)) && (!opts.periodType || p.periodType === opts.periodType)), opts.limit) : base.getMetrics(id, keys, opts);
    },
    async getStatementLines(id, opts = {}) {
      const mine = (await own()).get(id);
      return mine ? ((opts.periodType ?? 'ANNUAL') === 'ANNUAL' ? mine.lines.slice(0, opts.limit ?? 10) : []) : base.getStatementLines(id, opts);
    },
    async getMergers(id) { return (await own()).get(id)?.mergers ?? mergersOf(id); },
    async getRedFlags(id) { return (await own()).get(id)?.flags ?? base.getRedFlags(id); },
    async getHistory(ids, keys, periodTypes) {
      const [shared, mine] = await Promise.all([(base.getHistory ?? keptMarket.getHistory)(ids, keys, periodTypes), own()]);
      return shared.map((h) => { const o = mine.get(h.instrument.id); return o ? { instrument: withOwn(h.instrument, mine), points: withStated(o.points, h.points).filter((p) => keys.includes(p.key) && (!periodTypes || periodTypes.includes(p.periodType))) } : h; });
    },
  };
}
