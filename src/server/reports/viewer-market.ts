import 'server-only';
import type { MarketService, MetricPoint } from '@/contracts';
import { marketService } from '@/server/market';
import { getHistory } from '@/server/market/metrics';
import { ownFigures, withOwn, type OwnFigures } from './private-figures';

/**
 * Market data as one person sees it: the shared data, and for a company we have no accounts of, the figures they
 * confirmed from their own report. Made for one person and one request, so nothing can be kept for the next one.
 * Lists of companies, the company page and prices stay the shared ones: figures of one person never enter a ranking.
 */
export interface ViewerMarket extends MarketService { getHistory: typeof getHistory; own(): Promise<ReadonlyMap<string, OwnFigures>> }

export function viewerMarket(viewerId: string | null, instrumentIds?: readonly string[], base: MarketService = marketService): ViewerMarket {
  let loaded: Promise<ReadonlyMap<string, OwnFigures>> | undefined;
  const own = () => (loaded ??= ownFigures(viewerId, instrumentIds));
  const newest = (points: readonly MetricPoint[], limit: number) => { const seen = new Map<string, number>(); return points.filter((p) => { const k = `${p.key}|${p.periodType}`, n = seen.get(k) ?? 0; seen.set(k, n + 1); return n < limit; }); };
  return {
    ...base, own,
    async getInstrument(id) { const [i, mine] = await Promise.all([base.getInstrument(id), own()]); return i && withOwn(i, mine); },
    async searchInstruments(q, opts) { const [found, mine] = await Promise.all([base.searchInstruments(q, opts), own()]); return found.map((i) => withOwn(i, mine)); },
    async getMetrics(id, keys, opts = {}) {
      const mine = (await own()).get(id);
      return mine ? newest(mine.points.filter((p) => (!keys || keys.includes(p.key)) && (!opts.periodType || p.periodType === opts.periodType)), opts.limit ?? 12) : base.getMetrics(id, keys, opts);
    },
    async getStatementLines(id, opts = {}) {
      const mine = (await own()).get(id);
      return mine ? ((opts.periodType ?? 'ANNUAL') === 'ANNUAL' ? mine.lines.slice(0, opts.limit ?? 10) : []) : base.getStatementLines(id, opts);
    },
    async getRedFlags(id) { return (await own()).get(id)?.flags ?? base.getRedFlags(id); },
    async getHistory(ids, keys, periodTypes) {
      const [shared, mine] = await Promise.all([getHistory(ids, keys, periodTypes), own()]);
      return shared.map((h) => { const o = mine.get(h.instrument.id); return o ? { instrument: withOwn(h.instrument, mine), points: o.points.filter((p) => keys.includes(p.key) && (!periodTypes || periodTypes.includes(p.periodType))) } : h; });
    },
  };
}
