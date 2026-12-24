import 'server-only';
import { METRIC_BY_KEY, type InstrumentRef, type MetricSeries } from '@/contracts';
import { toRef } from '@/server/market/instruments';
import { getHistory } from '@/server/market/metrics';
import { TREND_KEYS } from './figures';

export interface CompanyHistory { instrument: InstrumentRef; metrics: MetricSeries[] }
export type Histories = ReadonlyMap<string, CompanyHistory>;

/** Revenue, profit and any measure a reason uses, for every company on a screen, in one trip. */
export async function companyHistory(ids: readonly string[], extra: readonly string[] = []): Promise<Histories> {
  const keys = [...new Set<string>([...TREND_KEYS, ...extra])];
  const found = await getHistory([...new Set(ids)], keys);
  return new Map(found.map(({ instrument, points }) => [instrument.id, {
    instrument: toRef(instrument),
    metrics: keys.flatMap((key) => {
      const history = points.filter((p) => p.key === key);
      const definition = METRIC_BY_KEY.get(key);
      return definition && history.length ? [{ definition, history, latest: history[0]! }] : [];
    }),
  }]));
}
