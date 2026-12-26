/** Machine names of our sources and what people see instead. Add a source here and every screen follows. */
const NAMES: readonly (readonly [RegExp, string])[] = [
  [/^sec-edgar(?::companyfacts)?/, 'SEC filings (EDGAR)'],
  [/^Annual report filed in the US \(Form 20-F\), US GAAP accounts/, 'Yearly report to the US regulator, by US accounting rules (Form 20-F, US GAAP)'],
  [/^Annual report filed in the US \(Form 20-F\), IFRS accounts/, 'Yearly report to the US regulator, by international accounting rules (Form 20-F, IFRS)'],
  [/^upload\b/, 'Your document'],
  [/^your-report(?::[\w,-]+)?/, 'From your report'],
  [/^india-vendor\b/, 'Licensed Indian market data'],
  [/^computed(?::[\w-]+)?/, 'Calculated from the figures we hold'],
  [/^your saved work\b/, 'Your saved work'],
];
const one = (source: string) => { const found = NAMES.find(([p]) => p.test(source)); return found ? source.replace(found[0], found[1]) : source; };

/** Keeps any note on how a figure was worked out: "SEC filings (EDGAR, fourth quarter: full year minus nine months)". */
export function sourceLabel(source: string): string;
export function sourceLabel(source: string | null | undefined): string | null;
export function sourceLabel(source: string | null | undefined): string | null {
  return source ? source.split(' + ').map(one).join(' and ').replaceAll(') (derived, ', ', ') : null;
}
