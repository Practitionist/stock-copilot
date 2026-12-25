import 'server-only';
import { METRIC_BY_KEY, type ThesisView } from '@/contracts';
import { getHistory } from '@/server/market/metrics';
import { toMeasures, type Measure } from './measures';

/** The figures behind the number reasons of some theses, by company. */
export type ReasonHistory = ReadonlyMap<string, Measure[]>;

/** One trip (two queries side by side) however many theses there are. None when every reason is in words. */
export async function reasonHistory(theses: readonly Pick<ThesisView, 'instrument' | 'claims'>[]): Promise<ReasonHistory> {
  const measured = theses.filter((t) => t.claims.some((c) => c.metricKey));
  const keys = [...new Set(measured.flatMap((t) => t.claims.flatMap((c) => c.metricKey ?? [])))];
  const found = await getHistory([...new Set(measured.map((t) => t.instrument.id))], keys, undefined, 13);
  return new Map(found.map(({ instrument, points }) => [instrument.id, toMeasures({
    metrics: keys.flatMap((key) => { const definition = METRIC_BY_KEY.get(key); const history = points.filter((p) => p.key === key); return definition && history.length ? [{ definition, history, latest: null }] : []; }),
  })]));
}
