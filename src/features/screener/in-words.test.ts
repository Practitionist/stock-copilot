import assert from 'node:assert/strict';
import { test } from 'node:test';
import { screenQuerySchema } from '../../contracts/screener.ts';
import { inWords } from './in-words.ts';

const f = (metricKey: string, operator: string, value: number) => ({ metricKey, operator, value });
const say = (over: object) => inWords(screenQuerySchema.parse(over));
test('a screen reads as one line', () => {
  assert.equal(say({ filters: [f('roe', 'GTE', 15), f('net_margin', 'GTE', 10)] }), 'ROE at least 15%, net margin at least 10%.');
  assert.equal(say({ country: 'IN', sectors: ['Technology'], filters: [f('net_margin', 'LT', 7.5), f('piotroski_f', 'GT', 6)] }), 'India, Technology. Net margin below 7.5%, Piotroski F-Score above 6.');
  assert.equal(say({ country: 'US', filters: [f('revenue', 'GT', 1e11)] }), 'United States. Revenue above $100 billion.');
  assert.equal(say({ filters: [f('fcf', 'GT', 0)] }), 'Free cash flow above 0.');
  assert.equal(say({}), 'Every company we cover.');
  assert.equal(say({ sectors: ['A', 'B', 'C'] }), '3 sectors. Every company.');
});
