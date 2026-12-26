import { z } from 'zod';
import { METRIC_KEYS } from '../../../../contracts/metrics.ts';
import file from './figures.json';

/**
 * Ratios that Indian banks print in their own annual reports, copied by hand and by script and each checked twice: in the
 * text of the page and in a picture of it (docs/architecture/market-data.md). Figures, labels, page numbers and links
 * only, never words of a report. They follow the rules of the Reserve Bank of India and are for the bank alone, without its subsidiaries.
 */
const schema = z.strictObject({
  checkedOn: z.iso.date(),
  banks: z.array(z.strictObject({
    id: z.string(), name: z.string(),
    /** By the year the document is about. */
    documents: z.record(z.string(), z.strictObject({ title: z.string(), url: z.url({ protocol: /^https$/ }) })),
    rows: z.array(z.strictObject({ doc: z.number().int(), /** Of the PDF file, not the number printed on it. Null for a web page. */ page: z.number().int().positive().nullable(), metric: z.string().refine((k) => METRIC_KEYS.includes(k)), label: z.string(), /** How the ratio is measured, or what is unlike other years. */ note: z.string().optional(), /** Why it cannot be ranked with what the other banks print. */ unlike: z.string().optional(), /** The bank's headline figure for the newest year, when it measures that in another way. */ also: z.strictObject({ value: z.number(), page: z.number().int() }).optional(), /** By the year that ends in March. Percent. */ values: z.record(z.string(), z.number()) })),
  })),
});
export const BANK_REPORTS = schema.parse(file);

/** Formula version of a figure we copied and did not work out. */
export const STATED = 'stated@1';
export const STATED_BASIS = 'As each bank states it under Indian (RBI) rules, for the bank alone without its subsidiaries.';
export interface StatedFigure { key: string; periodEnd: string; value: number; source: string; sourceUrl: string; label: string; basis: string; measuredBy: string | null; also: number | null; /** Of the same document, when it stands on another page. */ alsoPage?: number; alsoFrom?: { source: string; sourceUrl: string }; unlike?: string }

/** Where two reports give a year, the newer one counts. */
export function statedFigures(instrumentId: string): StatedFigure[] {
  const bank = BANK_REPORTS.banks.find((b) => b.id === instrumentId);
  const found = new Map<string, StatedFigure>();
  for (const row of bank?.rows.toSorted((a, b) => a.doc - b.doc) ?? []) {
    const document = bank!.documents[row.doc], at = (page: number | null) => ({ source: `${document.title}, ${bank!.name}${page ? `, page ${page}` : ''}`, sourceUrl: `${document.url}${page ? `#page=${page}` : ''}` });
    for (const [year, value] of Object.entries(row.values)) {
      found.set(`${row.metric}|${year}`, {
        key: row.metric, periodEnd: `${year}-03-31`, value, label: row.label, basis: STATED_BASIS, measuredBy: row.note ?? null, also: Number(year) === row.doc ? row.also?.value ?? null : null, ...(Number(year) === row.doc && row.also?.page && row.also.page !== row.page ? { alsoPage: row.also.page } : {}),
        ...(row.unlike ? { unlike: row.unlike } : {}), ...at(row.page), ...(Number(year) === row.doc && row.also ? { alsoFrom: at(row.also.page) } : {}),
      });
    }
  }
  return [...found.values()].sort((a, b) => a.key.localeCompare(b.key) || b.periodEnd.localeCompare(a.periodEnd));
}
