import type { CompanyView, MetricPoint } from '../../contracts/company.ts';
import { formatMetric, formatPeriod } from '../../lib/format.ts';

/** The last two yearly values of a metric that really are one year apart. */
export function lastTwoYears(history: readonly MetricPoint[]): { latest: MetricPoint; previous: MetricPoint } | null {
  const known = history.filter((p) => p.periodType === 'ANNUAL' && p.value !== null).sort((a, b) => b.periodEnd.localeCompare(a.periodEnd));
  const [latest, previous] = known;
  if (!latest || !previous) return null;
  const days = (Date.parse(latest.periodEnd) - Date.parse(previous.periodEnd)) / 86_400_000;
  return days > 330 && days < 400 ? { latest, previous } : null;
}

/** How far a metric must move in a year before we suggest asking why, in its own unit. */
const NOTABLE: Record<string, number> = { operating_margin: 1.5, gross_margin: 1.5, net_margin: 1.5, roce: 2, roe: 2, receivable_days: 7, inventory_days: 7, debt_to_equity: 0.15, nim: 0.2, gross_npa: 0.3, capital_adequacy: 1, casa: 2 };

/**
 * Questions worth asking about one company, each prompted by a figure or document we hold.
 * Without data there is nothing honest to suggest, so the list is empty.
 */
export function suggestQuestions(company: Pick<CompanyView, 'instrument' | 'metrics' | 'redFlags' | 'filings' | 'guidance'>, max = 4): string[] {
  const name = company.instrument.name;
  const out: string[] = [];
  const series = (key: string) => company.metrics.find((m) => m.definition.key === key);

  const moves = Object.entries(NOTABLE).flatMap(([key, limit]) => {
    const s = series(key);
    const pair = s && lastTwoYears(s.history);
    if (!s || !pair) return [];
    const size = Math.abs(pair.latest.value! - pair.previous.value!) / limit;
    return size >= 1 ? [{ s, pair, size }] : [];
  }).sort((a, b) => b.size - a.size);
  for (const { s, pair } of moves.slice(0, 2)) {
    const show = (p: MetricPoint) => formatMetric(p, s.definition.unit);
    out.push(`Why did ${name}’s ${inSentence(s.definition.label)} go from ${show(pair.previous)} to ${show(pair.latest)} in the year to ${formatPeriod(pair.latest.periodEnd)}?`);
  }
  const flag = [...company.redFlags].sort((a, b) => RANK[a.severity] - RANK[b.severity])[0];
  if (flag) out.push(`What do ${name}’s filings say about this flag: ${inSentence(flag.title.replace(/[.?!]+$/, ''))}?`);
  const annual = company.filings.filter((f) => f.type === 'ANNUAL_REPORT' && f.status === 'INDEXED' && !f.isUpload);
  if (annual.length >= 2) out.push(`What changed between ${name}’s last two annual reports?`);
  else if (annual.length === 1) out.push(`What risks does ${name} describe in its annual report?`);
  if (company.guidance.some((g) => g.status === 'OPEN')) out.push(`What has ${name}’s management said it will do, and by when?`);
  const cash = series('ocf_to_net_income')?.latest;
  if (cash?.value != null) out.push(`How much of ${name}’s profit arrived as cash?`);
  if (series('net_income')?.latest?.value != null) out.push(`How have ${name}’s sales and profit grown over the years we have?`);
  return [...new Set(out)].slice(0, max);
}
const RANK = { SERIOUS: 0, WATCH: 1, INFO: 2 } as const;
/** Lower-cases a leading ordinary word but leaves abbreviations such as ROCE and P/E alone. */
export const inSentence = (label: string): string => (/^[A-Z][a-z]/.test(label) && !/^(?:Beneish|Piotroski|Altman)\b/.test(label) ? label[0].toLowerCase() + label.slice(1) : label);
