import assert from 'node:assert/strict';
import test from 'node:test';
import type { MetricPoint } from '../../contracts/company.ts';
import { claimInputSchema } from '../../contracts/thesis.ts';
import { claimFromMeasure, conflictIn, directionIn, limitCurrency, meaning, newClaim, parseThreshold, preview, sentenceFor, starterMeasures, startOperator, toClaim, toDraft, type Measure } from './measures.ts';

const point = (value: number | null, periodType: 'ANNUAL' | 'QUARTER' = 'ANNUAL'): MetricPoint => ({ key: 'k', periodType, periodEnd: '2026-03-31', value, currency: null, status: value === null ? 'INSUFFICIENT_DATA' : 'OK', reason: null, formulaVersion: 'v', provenance: null });
const measure = (key: string, unit: Measure['unit'], points: MetricPoint[], currency = 'INR'): Measure => ({ key, label: key === 'roce' ? 'ROCE' : 'Revenue', plain: '', unit, group: 'growth', points: points.map((p) => ({ ...p, key, currency: unit === 'currency' ? currency : null })) });
const roce = measure('roce', 'percent', [point(23.4), point(6, 'QUARTER')]);
const revenue = measure('revenue', 'currency', [point(5e10)]);
const dollars = measure('revenue', 'currency', [point(1.9277e10)], 'USD');

test('an amount typed in crore is stored in rupees and read back the same', () => {
  const made = toClaim(newClaim({ kind: 'METRIC', metricKey: 'revenue', threshold: '1,234.5' }), [revenue], 'INR');
  assert.ok('claim' in made && made.claim.kind === 'METRIC');
  assert.equal(made.claim.threshold, 12_345_000_000);
  assert.equal(made.claim.text, 'Revenue stays at or above ₹1,234.5 crore');
  assert.equal(claimInputSchema.safeParse(made.claim).success, true);
  assert.equal(toDraft(made.claim, [revenue], 'INR').threshold, '1234.5');
});
test('scaling leaves no floating point tail', () => {
  const made = toClaim(newClaim({ kind: 'METRIC', metricKey: 'revenue', threshold: '0.07' }), [dollars], 'USD');
  assert.ok('claim' in made && made.claim.kind === 'METRIC');
  assert.equal(made.claim.threshold, 70000);
});
test('a limit is in the currency the company reports in, not the share’s', () => {
  const made = toClaim(newClaim({ kind: 'METRIC', metricKey: 'revenue', threshold: '18,000' }), [dollars], 'INR');
  assert.ok('claim' in made && made.claim.kind === 'METRIC');
  assert.deepEqual([made.claim.threshold, made.claim.text], [1.8e10, 'Revenue stays at or above $18,000 million']);
  assert.equal(toDraft(made.claim, [dollars], 'INR').threshold, '18000');
  assert.equal(limitCurrency(measure('revenue', 'currency', []), 'ANNUAL', 'INR'), 'INR');
});
test('a sentence in another currency is not relabelled', () => {
  const rupees = { kind: 'METRIC' as const, text: 'Sales stay above ₹1,50,000 crore', metricKey: 'revenue', operator: 'GTE' as const, threshold: 1.5e12, periodType: 'ANNUAL' as const };
  const draft = toDraft(rupees, [dollars], 'INR');
  assert.equal(draft.threshold, '');
  const made = toClaim({ ...draft, threshold: '18000' }, [dollars], 'INR');
  assert.ok('error' in made);
  assert.match(made.error, /in rupees, but the company reports in US dollars/);
});
test('the person’s own sentence is kept', () => {
  const made = toClaim(newClaim({ kind: 'METRIC', metricKey: 'roce', threshold: '15', text: 'It earns well on its money', ownText: true }), [roce], 'INR');
  assert.ok('claim' in made);
  assert.equal(made.claim.text, 'It earns well on its money');
});
test('what is not a number is refused, not guessed', () => {
  assert.deepEqual(['15', '-2.5', '1,000', '\u22123', '.5'].map(parseThreshold), [15, -2.5, 1000, -3, 0.5]);
  for (const bad of ['', '15%', 'ten', '1e5', '1.2.3', 'Infinity', '.']) assert.equal(parseThreshold(bad), null, bad);
  assert.deepEqual(toClaim(newClaim({ kind: 'METRIC', metricKey: 'roce', threshold: 'x' }), [roce], 'INR'), { error: 'Enter your limit as a number.' });
  assert.deepEqual(toClaim(newClaim({ text: ' ' }), [], 'INR'), { error: 'Write the reason, or remove it.' });
});
test('the preview uses the reading for the chosen period', () => {
  assert.equal(preview(roce, 'ANNUAL', 'GTE', 15).result, 'HOLDS');
  assert.equal(preview(roce, 'QUARTER', 'GTE', 15).result, 'BROKEN');
  assert.equal(preview(measure('roce', 'percent', [point(null)]), 'ANNUAL', 'GTE', 15).result, 'NO_DATA');
});
test('starting points need a real figure and never carry a limit', () => {
  assert.deepEqual(starterMeasures([measure('roce', 'percent', [point(null)]), measure('debt_to_equity', 'ratio', [point(0.4)])]).map((m) => m.key), ['debt_to_equity']);
  const c = claimFromMeasure(measure('debt_to_equity', 'ratio', [point(0.4)]));
  assert.deepEqual([c.operator, c.threshold], ['LTE', '']);
  assert.equal(sentenceFor(c, roce, 'INR'), '');
});

const debt: Measure = { ...measure('debt_to_equity', 'ratio', [point(0.71)]), label: 'Debt to equity' };
test('the direction starts from the words, then from what is better for the measure', () => {
  const cases: [string, string, string][] = [['debt_to_equity', '', 'LTE'], ['roce', '', 'GTE'], ['current_ratio', '', 'GTE'], ['debt_to_equity', 'not too much loan', 'LTE'], ['debt_to_equity', 'It has low debt', 'LTE'], ['roce', 'stays above its peers', 'GTE'], ['roce', 'never falls below the cost of money', 'GTE'], ['pe', 'the price is not too high', 'LTE'], ['receivable_days', 'customers pay quickly', 'LTE'], ['debt_to_equity', 'no more than equity', 'LTE'], ['debt_to_equity', 'debt doesn’t go above equity', 'LTE']];
  for (const [key, words, expected] of cases) assert.equal(startOperator(key, words), expected, `${key}: ${words}`);
  assert.equal(directionIn('The founders stay'), null);
  // The name of a thing is not a direction.
  for (const words of ['Its low-cost deposits stay above 40%', 'low cost deposits stay above 40%', 'Low-cost deposits']) assert.equal(startOperator('casa', words), 'GTE', words);
  assert.equal(directionIn('Its high-yield loans stay below 5%'), 'LTE');
  assert.equal(directionIn('Low cost of running the bank'), 'LTE');
  assert.equal(directionIn('Debt stays lower-than last year'), 'LTE');
});
test('says what a limit means and where the figure stands', () => {
  const c = newClaim({ kind: 'METRIC', metricKey: 'debt_to_equity', operator: startOperator('debt_to_equity'), threshold: '1' });
  assert.equal(meaning(c, debt, 'USD'), 'This holds while debt to equity is 1 or less. Now: 0.71, so it holds.');
  assert.match(meaning({ ...c, threshold: '0.5' }, debt, 'USD')!, /0\.5 or less\. Now: 0\.71, so it does not hold/);
  assert.equal(meaning({ ...c, threshold: '' }, debt, 'USD'), null);
  assert.match(meaning(newClaim({ kind: 'METRIC', metricKey: 'revenue', threshold: '1000' }), revenue, 'INR')!, /revenue is ₹1,000 crore or more\. Now: ₹5,000 crore/);
});
test('a sentence we wrote follows the limit when only the limit is edited', () => {
  const stored = { kind: 'METRIC', text: 'ROCE stays at or above 30%', metricKey: 'roce', operator: 'GTE', threshold: 30, periodType: 'ANNUAL' } as const;
  const made = toClaim({ ...toDraft(stored, [roce], 'INR'), threshold: '50' }, [roce], 'INR');
  assert.ok('claim' in made);
  assert.equal(made.claim.text, 'ROCE stays at or above 50%');
});
test('the person’s own sentence is questioned when it disagrees with the limit', () => {
  const own = (text: string, over = {}) => newClaim({ kind: 'METRIC', metricKey: 'roce', threshold: '50', text, ownText: true, ...over });
  assert.match(conflictIn(own('It earns 30% on its money'), roce)!, /says 30, but your limit is 50/);
  assert.match(conflictIn(own('ROCE stays below 50%'), roce)!, /lower is better/);
  for (const fine of ['It earns well over the next 3 years', 'It earns 50% since 2019', 'ROCE stays above 50%']) assert.equal(conflictIn(own(fine), roce), null, fine);
  assert.ok('error' in toClaim(own('It earns 30% on its money'), [roce], 'INR'));
  assert.ok('claim' in toClaim(own('It earns 30% on its money', { keepText: true }), [roce], 'INR'));
});
