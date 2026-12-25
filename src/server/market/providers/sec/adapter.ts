import 'server-only';
import type { MarketDataProvider, ProviderFiling, ProviderInstrument, ProviderStatement, StatementBundle } from '../types';
import { log } from '@/server/lib/log';
import { secFetch, secJson, SecRefusedError } from './client';
import { archiveUrl, filingTitle, newestAnnual, submissionsSchema, toEvents, toFilings, typeForForm, type Submissions } from './filings';
import { itemName } from '../types';
import { filerOfUsListing, indianFiler, indianFilerSource } from './india';
import { addFacts, factsOfReport } from './instance';
import { companyFactsSchema, normaliseCompanyFacts, type CompanyFacts, type SecStatement } from './normalise';
import { entityTypeFromSic, sectorFromSic } from './sic';

export const SEC_SOURCE = 'sec-edgar:companyfacts';
const cikOf = (i: ProviderInstrument) => (indianFiler(i.id)?.cik ?? i.cik ?? '').padStart(10, '0');
const today = () => new Date().toISOString().slice(0, 10);

// One ingest asks for the profile, filings and events of a company in turn; they are the same document.
let last: { cik: string; at: number; value: Promise<Submissions | null> } | null = null;
function submissions(i: ProviderInstrument): Promise<Submissions | null> {
  const cik = cikOf(i);
  if (last && last.cik === cik && Date.now() - last.at < 60_000) return last.value;
  const value = secJson(`https://data.sec.gov/submissions/CIK${cik}.json`).then((json) => (json === null ? null : submissionsSchema.parse(json)));
  value.catch(() => { last = null; });
  last = { cik, at: Date.now(), value };
  return value;
}

/** The source line people see, so it says how a figure was worked out and where a series changes meaning. */
export function sourceText(s: Pick<SecStatement, 'derivation' | 'definitionBreaks' | 'redefined' | 'fiscalLabel'>, base: string = SEC_SOURCE): string {
  const notes = [
    ...(s.derivation ? [`derived, ${s.derivation}`] : []),
    ...(s.redefined.length > 0 ? [`${s.redefined.map(itemName).join(', ')} shown under the definition used later`] : []),
    ...(s.definitionBreaks.length > 0 ? [`${s.definitionBreaks.map(itemName).join(', ')} defined differently before ${s.fiscalLabel}`] : []),
  ];
  return notes.length > 0 ? `${base} (${notes.join('; ')})` : base;
}

const MOST_XBRL = 60 * 1024 * 1024;
/**
 * The SEC's own table of figures can lack a report for months: in December 2026 it had only the cover of the reports
 * that Indian companies filed in the summer. The same tagged figures are attached to the report, and are read there.
 */
export async function withNewestReport(facts: CompanyFacts, cik: string, sub: Submissions | null): Promise<CompanyFacts> {
  const newest = sub && newestAnnual(cik, sub), book = facts.facts['ifrs-full'] ?? facts.facts['us-gaap'] ?? {};
  if (!newest || Object.values(book.Assets?.units ?? {}).some((list) => list.some((f) => f.accn === newest.accession || f.filed > newest.filedAt))) return facts;
  try {
    const file = await secFetch(newest.url, MOST_XBRL);
    return file ? addFacts(facts, factsOfReport(new TextDecoder().decode(file), newest)) : facts;
  } catch (e) {
    // The older years are still good without it.
    if (!(e instanceof SecRefusedError)) throw e;
    log.warn('sec.report_figures_refused', { cik });
    return facts;
  }
}

async function statements(i: ProviderInstrument): Promise<StatementBundle> {
  const cik = cikOf(i);
  const [json, sub] = await Promise.all([secJson(`https://data.sec.gov/api/xbrl/companyfacts/CIK${cik}.json`), submissions(i)]);
  if (json === null) return { statements: [], filings: [] };
  const indian = indianFiler(i.id);
  const lender = ['BANK', 'NBFC'].includes(indian?.entityType ?? entityTypeFromSic(Number(sub?.sic ?? 0)));
  const known = companyFactsSchema.parse(json);
  const normalised = normaliseCompanyFacts(indian ? await withNewestReport(known, cik, sub) : known, { lender, indianFiler: indian !== null });
  const statementRows = normalised.map((s): ProviderStatement => ({
    basis: 'CONSOLIDATED', periodType: s.periodType, periodEnd: s.periodEnd, fiscalLabel: s.fiscalLabel, currency: s.currency,
    items: s.definitionBreaks.length + s.redefined.length > 0 ? { ...s.items, definition: { breaks: s.definitionBreaks, redefined: s.redefined } } : s.items,
    source: sourceText(s, indian ? indianFilerSource(indian) : SEC_SOURCE),
    sourceUrl: archiveUrl(cik, s.accession), filedAt: s.filedAt, filingRef: s.accession,
  }));
  // Large filers' recent list covers only months, so filings behind older figures are added from the facts themselves.
  const filings = new Map<string, ProviderFiling>();
  for (const s of normalised) {
    const type = typeForForm(s.form);
    // A filing also restates earlier periods; its own period is the newest one it is the source for.
    if (!type || (filings.get(s.accession)?.periodEnd ?? '') >= s.periodEnd) continue;
    filings.set(s.accession, { externalId: s.accession, type, form: s.form, title: filingTitle(s.form, s.periodEnd), periodEnd: s.periodEnd, filedAt: s.filedAt, sourceUrl: archiveUrl(cik, s.accession), hasDocument: false });
  }
  return { statements: statementRows, filings: [...filings.values()] };
}

/** US public-domain source. Free to use, but the SEC requires a declared user agent and limits the request rate. */
export const secEdgarProvider: MarketDataProvider = {
  id: 'sec-edgar', label: 'SEC EDGAR', licence: 'PUBLIC',
  notReadyReason: () => null,
  // A filing belongs to one listing, so the US unit of a mapped Indian company has no figures of its own.
  covers: (i) => indianFiler(i.id) !== null || (i.country === 'US' && Boolean(i.cik) && !filerOfUsListing(i.id)),
  capabilities: {
    profile: async (i) => {
      const sub = await submissions(i);
      if (!sub) return null;
      const indian = indianFiler(i.id);
      if (indian) return { name: null, entityType: indian.entityType, sector: indian.sector, industry: indian.industry, about: null, aboutSource: null };
      const sic = Number(sub.sic ?? 0);
      return { name: sub.name, entityType: sic ? entityTypeFromSic(sic) : null, sector: sic ? sectorFromSic(sic) : null, industry: sub.sicDescription || null, about: null, aboutSource: null };
    },
    statements,
    filings: async (i) => { const sub = await submissions(i); return sub ? toFilings(cikOf(i), sub, today()) : []; },
    events: async (i) => { const sub = await submissions(i); return sub ? toEvents(cikOf(i), sub, today()) : []; },
    // No `bars`: the SEC publishes no prices, and we hold no licence for US prices.
  },
};
