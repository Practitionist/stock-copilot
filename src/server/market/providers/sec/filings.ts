import { z } from 'zod';
import type { ProviderEvent, ProviderFiling } from '../types';

const column = z.array(z.string());
export const submissionsSchema = z.object({
  name: z.string(), sic: z.string().nullish(), sicDescription: z.string().nullish(),
  filings: z.object({ recent: z.object({ accessionNumber: column, filingDate: column, reportDate: column, form: column, primaryDocument: column, items: column }) }),
});
export type Submissions = z.infer<typeof submissionsSchema>;

const TYPES: Record<string, string> = { '10-K': 'ANNUAL_REPORT', '20-F': 'ANNUAL_REPORT', '40-F': 'ANNUAL_REPORT', '10-Q': 'QUARTERLY_REPORT', '8-K': 'CURRENT_REPORT' };
export const typeForForm = (form: string): string | null => TYPES[form.replace(/\/A$/, '')] ?? null;

/** Current-report item numbers we understand (SEC Form 8-K). */
const ITEMS: Record<string, { type: string; title: string }> = {
  '1.01': { type: 'OTHER', title: 'Material agreement signed' },
  '1.03': { type: 'OTHER', title: 'Bankruptcy or receivership' },
  '2.01': { type: 'OTHER', title: 'Acquisition or sale completed' },
  '2.02': { type: 'RESULTS', title: 'Results announced' },
  '3.01': { type: 'OTHER', title: 'Listing notice received' },
  '4.01': { type: 'AUDITOR_CHANGE', title: 'Change of auditor' },
  '4.02': { type: 'OTHER', title: 'Earlier financial statements should no longer be relied on' },
  '5.02': { type: 'MANAGEMENT_CHANGE', title: 'Change of directors or senior managers' },
};

export const archiveUrl = (cik: string, accession: string, document?: string) =>
  `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${accession.replaceAll('-', '')}/${document ? encodeURIComponent(document) : `${accession}-index.htm`}`;

const isPage = (document: string) => /\.html?$/i.test(document);
/** The newest yearly report and the address of the XBRL file the SEC makes from it. Null when it has none, as before inline XBRL. */
export function newestAnnual(cik: string, sub: Submissions): { accession: string; form: string; filedAt: string; url: string } | null {
  const r = rows(sub).filter((x) => typeForForm(x.form) === 'ANNUAL_REPORT' && isDate(x.filed)).sort((a, b) => b.filed.localeCompare(a.filed))[0];
  return r && /\.(?:htm|xml)$/.test(r.document) ? { accession: r.accession, form: r.form, filedAt: r.filed, url: archiveUrl(cik, r.accession, r.document.replace(/\.htm$/, '_htm.xml')) } : null;
}

const label = (form: string) => form.replace(/\/A$/, ' (amended)');
const KIND: Record<string, string> = { ANNUAL_REPORT: 'Annual report', QUARTERLY_REPORT: 'Quarterly report', CURRENT_REPORT: 'Current report' };
export const filingTitle = (form: string, periodEnd: string | null) => `${KIND[typeForForm(form) ?? ''] ?? 'Filing'} ${label(form)}${periodEnd ? `, ${typeForForm(form) === 'CURRENT_REPORT' ? 'dated' : 'period ended'} ${periodEnd}` : ''}`;

const isDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d);

function rows(sub: Submissions) {
  const r = sub.filings.recent;
  return r.accessionNumber.map((accession, i) => ({ accession, form: r.form[i] ?? '', filed: r.filingDate[i] ?? '', report: r.reportDate[i] ?? '', document: r.primaryDocument[i] ?? '', items: (r.items[i] ?? '').split(',').filter(Boolean) }));
}

/** 10-K, 10-Q and their amendments in full; 8-Ks from the last two years. */
export function toFilings(cik: string, sub: Submissions, today: string): ProviderFiling[] {
  const cutoff = `${Number(today.slice(0, 4)) - 2}${today.slice(4)}`;
  return rows(sub).flatMap((r): ProviderFiling[] => {
    const type = typeForForm(r.form);
    if (!type || (type === 'CURRENT_REPORT' && r.filed < cutoff)) return [];
    const periodEnd = isDate(r.report) ? r.report : null;
    return [{ externalId: r.accession, type, form: r.form, title: filingTitle(r.form, periodEnd), periodEnd, filedAt: isDate(r.filed) ? r.filed : null, sourceUrl: archiveUrl(cik, r.accession, isPage(r.document) ? r.document : undefined), hasDocument: isPage(r.document) }];
  });
}

export function toEvents(cik: string, sub: Submissions, today: string): ProviderEvent[] {
  const cutoff = `${Number(today.slice(0, 4)) - 2}${today.slice(4)}`;
  return rows(sub).flatMap((r) => (r.form.startsWith('8-K') && r.filed >= cutoff ? r.items : []).flatMap((item): ProviderEvent[] => {
    const known = ITEMS[item];
    const date = isDate(r.report) ? r.report : r.filed;
    return known && isDate(date) ? [{ ...known, date, sourceUrl: archiveUrl(cik, r.accession, r.document || undefined) }] : [];
  }));
}
