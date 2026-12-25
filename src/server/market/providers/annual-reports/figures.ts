import { z } from 'zod';
import { LINE_ITEMS, type LineItem, type StatementItems } from '../../../../contracts/metrics.ts';
import file from './figures.json';

/**
 * Yearly accounts two Indian companies print in their own annual reports: for the whole group, under Indian accounting
 * rules. Every printed figure is kept once, with its page, and `into` says which of our lines it is added to or, with a
 * minus, taken off. Figures, labels, page numbers and links only, never words of a report (docs/architecture/market-data.md).
 * Earnings per share are kept only for years counted after the last bonus issue, so that no line mixes two share counts.
 */
const isLine = (k: string) => (LINE_ITEMS as readonly string[]).includes(k.replace(/^-/, ''));
const schema = z.strictObject({
  checkedOn: z.iso.date(),
  companies: z.array(z.strictObject({
    id: z.string(), name: z.string(), /** What a printed 1 stands for, in rupees. Earnings per share are printed in rupees. */ unit: z.number().int().positive(),
    /** By the year the document is about. */
    documents: z.record(z.string(), z.strictObject({ title: z.string(), url: z.url({ protocol: /^https$/ }) })),
    rows: z.array(z.strictObject({ doc: z.number().int(), /** Of the PDF file, not the number printed on it. */ page: z.number().int().positive(), label: z.string(), into: z.array(z.string().refine(isLine)).min(1), values: z.record(z.string(), z.number()) })),
  })),
});
export const ANNUAL_REPORTS = schema.parse(file);

/** As for the ratios of banks, so that figures of one report show one source. */
const sourceText = (title: string, name: string, page: number) => `${title}, ${name}, page ${page}`;
export const isAnnualReportSource = (source: string) => /^Annual report \d{4}-\d{2}, /.test(source);
const companyOf = (instrumentId: string) => ANNUAL_REPORTS.companies.find((c) => c.id === instrumentId);
export const hasAnnualReports = (instrumentId: string): boolean => companyOf(instrumentId) !== undefined;

export interface ReportYear { doc: number; periodEnd: string; items: StatementItems; source: string; sourceUrl: string }
/** Each report gives its own year and the one before. The older report comes first, so a changed figure shows as changed later. */
export function reportYears(instrumentId: string): ReportYear[] {
  const company = companyOf(instrumentId);
  if (!company) return [];
  return Object.keys(company.documents).map(Number).sort((a, b) => a - b).flatMap((doc) => {
    const rows = company.rows.filter((r) => r.doc === doc), years = [...new Set(rows.flatMap((r) => Object.keys(r.values)))].sort();
    const { title, url } = company.documents[doc], first = Math.min(...rows.map((r) => r.page));
    return years.map((year) => {
      const sums = new Map<LineItem, number>();
      for (const r of rows) for (const to of year in r.values ? r.into : []) {
        const item = to.replace(/^-/, '') as LineItem;
        sums.set(item, (sums.get(item) ?? 0) + (to.startsWith('-') ? -1 : 1) * r.values[year]);
      }
      // Rounded to a rupee, or a paisa per share: sums of printed decimals leave dust.
      const items = Object.fromEntries([...sums].map(([k, v]) => [k, k === 'eps' ? Math.round(v * 100) / 100 : Math.round(v * company.unit)]));
      return { doc, periodEnd: `${year}-03-31`, items, source: sourceText(title, company.name, first), sourceUrl: `${url}#page=${first}` };
    });
  });
}

/** Where a figure stands: the page of the first of `items` in the report behind `sourceUrl`. Null for any other source. */
export function reportPage(instrumentId: string, sourceUrl: string | null, items: readonly string[]): { source: string; sourceUrl: string } | null {
  const company = companyOf(instrumentId), url = sourceUrl?.split('#')[0];
  const [doc, document] = Object.entries(company?.documents ?? {}).find(([, d]) => d.url === url) ?? [];
  const row = document && items.flatMap((i) => company!.rows.find((r) => r.doc === Number(doc) && r.into.some((to) => to.replace(/^-/, '') === i)) ?? [])[0];
  return row ? { source: sourceText(document.title, company!.name, row.page), sourceUrl: `${document.url}#page=${row.page}` } : null;
}

const NOTES: Readonly<Record<string, readonly string[]>> = {
  'NSE:HDFCBANK': ['Since the merger the accounts take in a life insurer. Its premiums count as income and its payouts as costs, so revenue from the year to March 2024 is higher, and profit as a share of it lower, for that reason too.'],
};
export const annualReportGaps = (instrumentId: string): string[] => [
  'The accounts are the ones the company publishes in India: the whole group, under Indian accounting rules, yearly only.',
  ...(NOTES[instrumentId] ?? []),
];
