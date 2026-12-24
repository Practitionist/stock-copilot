import assert from 'node:assert/strict';
import test from 'node:test';
import { displayName } from './company-name.ts';
import { sourceLabel } from './source-label.ts';
import { endSentence, quoteParts, readableQuote } from './text.ts';

test('company names are tidied by fixed rules', () => {
  const cases: [string, string][] = [
    ['COSTCO WHOLESALE CORP /NEW', 'Costco Wholesale Corp'], ['BANK OF AMERICA CORP /DE/', 'Bank of America Corp'], ['KVH INDUSTRIES INC \\DE\\', 'KVH Industries Inc'], ['WELLS FARGO & COMPANY/MN', 'Wells Fargo & Company'],
    ['JPMORGAN CHASE & CO', 'JPMorgan Chase & Co'], ['AT&T INC.', 'AT&T Inc.'], ['M&T BANK CORP', 'M&T Bank Corp'], ['COCA COLA CO', 'Coca Cola Co'], ['MCKESSON CORP', 'McKesson Corp'], ["O'REILLY AUTOMOTIVE INC", "O'Reilly Automotive Inc"],
    ['AMAZON.COM, INC.', 'Amazon.com, Inc.'], ['CVS HEALTH CORP', 'CVS Health Corp'], ['ASSOCIATED BANC-CORP', 'Associated Banc-Corp'], ['ICICI PRUDENTIAL GOLD ETF', 'ICICI Prudential Gold ETF'], ['NIPPON INDIA NIFTY 50', 'Nippon India Nifty 50'],
  ];
  for (const [from, to] of cases) assert.equal(displayName(from), to);
});
test('a name that already has lower-case letters keeps its capitals', () => {
  for (const name of ['NIKE, Inc.', 'Apple Inc.', 'Tata Consultancy Services Limited', 'A.P. Moller - Maersk A/S']) assert.equal(displayName(name), name);
  assert.equal(displayName('Terrestrial Energy Inc. /DE/'), 'Terrestrial Energy Inc.');
  assert.equal(displayName(displayName('COSTCO WHOLESALE CORP /NEW')), 'Costco Wholesale Corp');
});
test('a sentence never ends in two full stops', () => {
  assert.equal(endSentence('We have figures for Apple Inc.'), 'We have figures for Apple Inc.');
  assert.equal(endSentence('We have figures for Titan'), 'We have figures for Titan.');
});
test('table rows are laid out without changing a word', () => {
  const stored = 'Term Debt\nMaturities | 2026 | 2025\nTotal term debt | 78,114 | 90,678';
  const parts = quoteParts(stored);
  assert.deepEqual(parts.map((p) => p.kind), ['text', 'row', 'row']);
  assert.equal(parts.map((p) => (p.kind === 'row' ? p.cells.join(' | ') : p.text)).join('\n'), stored);
  assert.equal(readableQuote(stored), 'Term Debt Maturities: 2026; 2025. Total term debt: 78,114; 90,678.');
  assert.deepEqual(quoteParts('A|B testing is prose'), [{ kind: 'text', text: 'A|B testing is prose' }]);
});
test('sources have names people know, and keep how a figure was worked out', () => {
  assert.equal(sourceLabel('sec-edgar:companyfacts'), 'SEC filings (EDGAR)');
  assert.equal(sourceLabel('sec-edgar:companyfacts (derived, fourth quarter: full year minus nine months)'), 'SEC filings (EDGAR, fourth quarter: full year minus nine months)');
  assert.equal(sourceLabel('sec-edgar + Vendor X'), 'SEC filings (EDGAR) and Vendor X');
  assert.equal(sourceLabel(null), null);
});
