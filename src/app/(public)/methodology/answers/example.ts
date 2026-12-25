/**
 * The worked example on the page. The company and its figures are made up, and the page says so. A test puts these sentences
 * through the checker that real answers go through, so the page cannot show a verdict that the checker does not give.
 */
export const EXAMPLE = {
  company: 'Example Industries', measure: 'Operating margin', metricKey: 'operating_margin',
  figures: [{ year: 2025, value: 18 }, { year: 2026, value: 16.4 }],
  sentences: [
    { text: 'Operating margin was 16.4% in FY2026, down from 18% in FY2025.', problem: null, why: 'Both figures, both years and the fall match.' },
    { text: 'Operating margin was 19.2% in FY2026.', problem: 'unsupported_number', why: 'No source it points to has 19.2%.' },
    { text: 'Operating margin improved to 16.4% in FY2026.', problem: 'unsupported_claim', why: 'The figure is right, but it went down from the year before.' },
    { text: 'Operating margin fell because customers paid late.', problem: 'unsupported_claim', why: 'A figure cannot give a reason. That needs a passage from a filing that says so.' },
  ],
} as const;
