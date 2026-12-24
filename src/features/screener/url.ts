import { METRIC_BY_KEY } from '../../contracts/metrics.ts';
import { amountCurrency, screenQuerySchema, type ScreenQuery } from '../../contracts/screener.ts';
import { lookSchema, PLAIN_LOOK, type Look } from './look.ts';

type Params = Record<string, string | string[] | undefined>;
const all = (v: string | string[] | undefined) => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
const first = (v: string | string[] | undefined) => all(v)[0];

/** The screen lives in the address, so it can be bookmarked, shared and paged. Anything unreadable is dropped. */
export function queryFromParams(params: Params): ScreenQuery {
  const filters = all(params.f).flatMap((raw) => {
    const [metricKey, operator, value] = raw.split(':');
    const n = Number(value);
    const ok = METRIC_BY_KEY.has(metricKey) && ['GTE', 'LTE', 'GT', 'LT'].includes(operator) && value !== '' && Number.isFinite(n);
    return ok ? [{ metricKey, operator, value: n }] : [];
  }).slice(0, 12);
  const [sortKey, direction] = (first(params.sort) ?? '').split(':');
  const sort = METRIC_BY_KEY.has(sortKey) && (direction === 'asc' || direction === 'desc') ? { metricKey: sortKey, direction } : undefined;
  const country = first(params.country);
  const page = Math.trunc(Number(first(params.page)));
  return screenQuerySchema.parse({
    country: country === 'IN' || country === 'US' ? country : 'ALL',
    currency: first(params.currency) === 'INR' || first(params.currency) === 'USD' ? first(params.currency) : undefined,
    sectors: all(params.sector).filter((s) => s.length <= 80).slice(0, 20),
    filters, sort, page: page >= 1 && page <= 500 ? page : 1,
  });
}

/** The view and its measures, from the same address. */
export const lookFromParams = (params: Params): Look => lookSchema.parse({
  view: first(params.view), measures: [...new Set(all(params.m))].filter((k) => METRIC_BY_KEY.has(k)).slice(0, 8), x: first(params.x), y: first(params.y),
});

export function hrefForQuery(query: ScreenQuery, look: Look = PLAIN_LOOK): string {
  const p = new URLSearchParams({ run: '1' });
  if (query.country !== 'ALL') p.set('country', query.country);
  if (query.currency && query.currency !== amountCurrency({ country: query.country })) p.set('currency', query.currency);
  query.sectors.forEach((s) => p.append('sector', s));
  query.filters.forEach((f) => p.append('f', `${f.metricKey}:${f.operator}:${f.value}`));
  if (query.sort) p.set('sort', `${query.sort.metricKey}:${query.sort.direction}`);
  if (query.page > 1) p.set('page', String(query.page));
  if (look.view !== 'list') p.set('view', look.view);
  look.measures.forEach((m) => p.append('m', m));
  if (look.x) p.set('x', look.x);
  if (look.y) p.set('y', look.y);
  return `/screener?${p.toString()}`;
}
