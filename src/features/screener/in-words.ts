import { METRIC_BY_KEY } from '../../contracts/metrics.ts';
import { amountCurrency, type ScreenQuery } from '../../contracts/screener.ts';
import { formatByUnit, formatNumber } from '../../lib/format.ts';
import { OPERATOR_LABEL } from './units.ts';

type Filter = ScreenQuery['filters'][number];
/** "at least 15%". Limits keep the digits that were typed, without a trailing ".0". */
export function limitInWords({ metricKey, operator, value }: Pick<Filter, 'metricKey' | 'operator' | 'value'>, screen: Pick<ScreenQuery, 'country' | 'currency'>): string {
  const unit = METRIC_BY_KEY.get(metricKey)?.unit;
  const currency = amountCurrency(screen);
  const amount = unit === 'percent' ? `${formatNumber(value)}%` : unit === 'ratio' ? `${formatNumber(value)}×` : unit === 'currency' ? (currency ? formatByUnit(value, unit, currency) : formatNumber(value)) : unit ? formatByUnit(value, unit) : formatNumber(value);
  return `${OPERATOR_LABEL[operator]} ${amount}`;
}
/** Lower case inside a sentence, except abbreviations and people's names. */
const inside = (label: string) => (/^[A-Z][a-z]/.test(label) && !/^(?:Beneish|Piotroski|Altman)\b/.test(label) ? label[0].toLowerCase() + label.slice(1) : label);
const MARKET = { IN: 'India', US: 'United States' } as const;

/** The whole screen as one line: "India, Technology. ROE at least 15%, net margin at least 10%." */
export function inWords(q: ScreenQuery): string {
  const where = [q.country === 'ALL' ? null : MARKET[q.country], ...(q.sectors.length > 2 ? [`${q.sectors.length} sectors`] : q.sectors)].filter(Boolean).join(', ');
  const what = q.filters.map((f, i) => { const label = METRIC_BY_KEY.get(f.metricKey)!.label; return `${i ? inside(label) : label} ${limitInWords(f, q)}`; }).join(', ');
  return [where, what || (where ? 'Every company' : 'Every company we cover')].filter(Boolean).map((t) => `${t}.`).join(' ');
}
