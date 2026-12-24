import type { Answer, Citation } from '@/contracts';

/*
 * For the component showcase (/dev/ui) only. The company is invented and every citation is marked TEST, so the evidence
 * sheet itself says these are not real figures. The costs add up: margin fell 4.4 points, of which yarn 3.6
 * and power and freight 0.8.
 */
const provenance = { source: 'Made-up example filing', sourceUrl: null, asOf: '2026-03-31', licence: 'TEST' } as const;
const fact = (id: string, label: string, display: string): Citation => ({ type: 'fact', id, label, display, formulaVersion: 'example', provenance });
const filing = { type: 'passage', filingId: 'example', filingTitle: 'Example Textiles annual report, year to Mar 2026', section: 'Management discussion', provenance } as const;

export const EXAMPLE_CITATIONS: readonly Citation[] = [
  fact('f1', 'Operating margin, year to Mar 2026', '11.8% (16.2% a year earlier)'),
  { ...filing, id: 'p1', page: 41, quote: 'Cotton yarn prices rose through the year and we could pass on only part of the increase to our customers.' },
  fact('f2', 'Yarn cost as a share of sales, year to Mar 2026', '54.7% (51.1% a year earlier)'),
  fact('f3', 'Power and freight as a share of sales, year to Mar 2026', '9.3% (8.5% a year earlier)'),
  { ...filing, id: 'p2', page: 42, quote: 'Wage costs moved in line with sales during the year.' },
];
export const EXAMPLE_ANSWER: Answer = {
  headline: 'Operating margin fell to 11.8% because yarn cost more and prices did not keep up.',
  headlineCitationIds: ['f1', 'p1'],
  sections: [{
    title: 'What changed in costs',
    blocks: [
      { text: 'Yarn took 54.7% of sales, up from 51.1%. That is 3.6 of the 4.4 points the margin lost.', citationIds: ['f2', 'f1'] },
      { text: 'Power and freight rose from 8.5% to 9.3% of sales, which is the other 0.8 points.', citationIds: ['f3'] },
      { text: 'Wages kept pace with sales, so they did not add to the fall.', citationIds: ['p2'] },
    ],
  }],
  gaps: ['The report does not say how much of the increase was passed on.'],
  followUps: [],
};
export const EXAMPLE_MARGINS = [
  { label: 'Mar 2022', value: 17.1 }, { label: 'Mar 2023', value: 16.4 }, { label: 'Mar 2024', value: 17.8 },
  { label: 'Mar 2025', value: 16.2 }, { label: 'Mar 2026', value: 11.8 },
];
