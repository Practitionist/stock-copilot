import 'server-only';
import { METRIC_BY_KEY, type InstrumentRef, type MetricPoint, type Quote } from '@/contracts';
import { db } from '@/server/db';
import { getLatestAnnual } from '@/server/market/metrics';
import { getQuotes, noQuoteReason } from '@/server/market/prices';
import { COMPARED } from './compared';

export interface CompanyFacts { quote: Quote | null; quoteReason: string | null; points: MetricPoint[] }

/** Facts for every company on the page in three queries side by side, however many companies there are. */
export async function latestFacts(instruments: readonly InstrumentRef[]): Promise<Map<string, CompanyFacts>> {
  const all = [...new Map(instruments.map((i) => [i.id, i])).values()];
  const [quotes, points, rows] = await Promise.all([getQuotes(all), getLatestAnnual(all, [...COMPARED]), db.instrument.findMany({ where: { id: { in: all.map((i) => i.id) } } })]);
  return new Map(all.map((i) => {
    const row = rows.find((r) => r.id === i.id);
    const quote = quotes.get(i.id) ?? null;
    return [i.id, { quote, quoteReason: quote ? null : row ? noQuoteReason(row) : 'We do not know this company.', points: points.get(i.id) ?? [] }];
  }));
}
/** A bank has no debt to equity in the usual sense. Saying so keeps the columns the same for every company. */
export const applies = (key: string, instrument: InstrumentRef): boolean => (METRIC_BY_KEY.get(key)?.appliesTo as readonly string[]).includes(instrument.entityType);
