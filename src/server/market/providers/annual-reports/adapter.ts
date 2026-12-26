import 'server-only';
import type { MarketDataProvider } from '../types';
import { hasAnnualReports, reportYears } from './figures';

/** Accounts from a company's own annual reports, kept in this repository. Needs no network. Everything else about these companies comes from the SEC. */
export const annualReportsProvider: MarketDataProvider = {
  id: 'annual-reports', label: 'Annual reports of the companies', licence: 'PUBLIC',
  notReadyReason: () => null,
  covers: (i) => hasAnnualReports(i.id),
  capabilities: {
    statements: async (i) => ({
      filings: [], replacesOthers: true,
      statements: reportYears(i.id).map((y) => ({ basis: 'CONSOLIDATED', periodType: 'ANNUAL', periodEnd: y.periodEnd, fiscalLabel: `FY${y.periodEnd.slice(0, 4)}`, currency: 'INR', items: y.items, source: y.source, sourceUrl: y.sourceUrl, filedAt: null, filingRef: null })),
    }),
  },
};
