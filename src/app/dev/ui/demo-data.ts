import { METRIC_BY_KEY, type MetricSeries, type RedFlag } from '@/contracts';

const provenance = { source: 'Made-up filing', sourceUrl: null, asOf: '2026-03-31', licence: 'TEST' } as const;
const series = (key: string, values: (number | null)[]): MetricSeries => {
  const history = values.map((value, i) => ({
    key, periodType: 'ANNUAL' as const, periodEnd: `${2022 + i}-03-31`, value, currency: METRIC_BY_KEY.get(key)!.unit === 'currency' ? 'INR' : null,
    status: value === null ? 'INSUFFICIENT_DATA' as const : 'OK' as const,
    reason: value === null ? 'The balance sheet for this year does not report shareholders’ equity.' : null,
    formulaVersion: 'demo', provenance,
  }));
  return { definition: METRIC_BY_KEY.get(key)!, history, latest: history.at(-1) ?? null };
};

export const SERIES: MetricSeries[] = [
  series('revenue', [8_12_00_00_000, 9_40_00_00_000, 10_05_00_00_000, 11_20_00_00_000, 11_90_00_00_000]),
  series('operating_margin', [17.1, 16.4, 17.8, 16.2, 11.8]),
  series('roe', [19.2, null, 18.1, 17.0, 9.4]),
  series('debt_to_equity', [0.42, 0.4, 0.38, 0.55, 0.81]),
];

export const FLAGS: RedFlag[] = [
  { id: 'a', severity: 'WATCH', title: 'Borrowing rose faster than equity', explanation: 'Debt to equity went from 0.55 to 0.81 in a year.', metricKeys: ['debt_to_equity'], periodEnd: '2026-03-31' },
  { id: 'b', severity: 'SERIOUS', title: 'Profit is not turning into cash', explanation: 'Cash from operations was below reported profit for three years running.', metricKeys: ['ocf_to_net_income'], periodEnd: '2026-03-31' },
];

export const BARS = Array.from({ length: 90 }, (_, i) => {
  const close = 400 + i + 30 * Math.sin(i / 7);
  return { date: new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10), open: close - 9 * Math.sin(i * 1.7), high: close + 12, low: close - 12, close, volume: 1000 + 600 * Math.sin(i * 2.3) };
});

export const PLANS = ['Sample free', 'Sample middle', 'Sample top'].map((name, i) => ({
  id: `demo-${i}`, name, quickPerMonth: (i + 1) * 10, deepPerMonth: i, thesisLimit: (i + 1) * 3, features: [],
  prices: i === 0 ? [] : [{ id: `m${i}`, interval: 'MONTH', currency: 'INR', amountMinor: i * 11100 }, { id: `y${i}`, interval: 'YEAR', currency: 'INR', amountMinor: i * 111100 }],
}));
