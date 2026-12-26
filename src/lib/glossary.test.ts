import assert from 'node:assert/strict';
import test from 'node:test';
import { METRIC_KEYS } from '../contracts/metrics.ts';
import { STATEMENT_FORMULAS } from '../server/finance/metrics/registry.ts';
import { explainFirst, FORMULA_WORDS, howWorkedOut } from './glossary.ts';
import { sourceLabel } from './source-label.ts';
import { partOf, plural } from './plural.ts';

test('every measure says how it is worked out, and reported ones agree with the engine', () => {
  assert.deepEqual(Object.keys(FORMULA_WORDS).sort(), [...METRIC_KEYS].sort());
  for (const [key, f] of STATEMENT_FORMULAS) assert.equal(FORMULA_WORDS[key] === null, /^Reported/.test(f.formula), key);
});
test('a source says reported or calculated in words, never a formula code', () => {
  const say = (label: string, formulaVersion: string | null, source = 'sec-edgar') => howWorkedOut({ label, formulaVersion, provenance: { source } });
  assert.equal(say('Apple Inc.: Revenue, year to 26 September 2026', 'revenue@1'), 'Reported');
  assert.equal(say('Apple Inc.: Operating margin (EBIT), year to 26 September 2026', 'margin@1'), 'Calculated by us from the filing: profit before interest and tax, divided by revenue.');
  assert.match(say('Apple Inc.: Revenue, quarter to 26 September 2026', 'revenue@1', 'sec-edgar (derived, full year minus nine months)'), /^Calculated by us/);
  assert.match(say('Growth (calculated: a from f1)', 'growth@1'), /^Calculated by us/);
  assert.equal(say('HDFC Bank: Gross bad loans, year to 31 March 2026', 'stated@1', 'Annual report 2025-26, HDFC Bank, page 400'), 'As printed by the bank');
  assert.equal(say('Companies that meet the filters', null), 'Reported');
});
test('a term is explained once, where it first appears', () => {
  const parts = explainFirst(['ROCE rose. EBIT and ROCE matter.', 'The 10-K says EBIT (profit) fell.', 'ROCE again']);
  assert.deepEqual(parts.map((p) => p.map((x) => x.text).join('')), ['ROCE rose. EBIT and ROCE matter.', 'The 10-K says EBIT (profit) fell.', 'ROCE again']);
  assert.deepEqual(parts.flat().flatMap((p) => (p.meaning ? [p.text.trim().split(' ').at(-1)] : [])), ['ROCE', 'EBIT', '10-K']);
});
test('the words of a lender and of our own product are explained too', () => {
  for (const [text, meaning] of [['Its credit cost rose.', /set aside/], ['Provision coverage fell.', /bad loans/], ['The CASA ratio fell.', /low-cost/], ['Turn it into a thesis.', /reason/]] as const) assert.match(explainFirst([text])[0].find((p) => p.meaning)?.meaning ?? '', meaning, text);
});
test('a source is named in everyday words, with its short form in brackets', () => {
  assert.equal(sourceLabel('Annual report filed in the US (Form 20-F), US GAAP accounts'), 'Yearly report to the US regulator, by US accounting rules (Form 20-F, US GAAP)');
  assert.equal(sourceLabel('Annual report filed in the US (Form 20-F), IFRS accounts'), 'Yearly report to the US regulator, by international accounting rules (Form 20-F, IFRS)');
});
test('one and many', () => {
  assert.deepEqual([plural(1, 'full report'), plural(0, 'full report'), plural(2, 'company', 'companies')], ['1 full report', '0 full reports', '2 companies']);
  assert.deepEqual([partOf(1, 14, 'holding'), partOf(3, 14, 'holding'), partOf(1, 1, 'holding')], ['1 of 14 holdings has', '3 of 14 holdings have', '1 of 1 holding has']);
});
