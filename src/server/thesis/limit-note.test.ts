import assert from 'node:assert/strict';
import { test } from 'node:test';
import { limitChangeIn, limitNote } from './limit-note.ts';

const say = (from: [string, number], to: [string, number], metricKey: string, explanation = '', text = '') =>
  limitChangeIn({ claimId: 'a', metricKey, explanation, text, triggerKey: ['manual:1:x', 'limit:b:GTE:1:GTE:2', limitNote({ id: 'a', operator: from[0], threshold: from[1] }, { operator: to[0], threshold: to[1] })].filter(Boolean).join(';') });

test('says what happened to a limit in its own unit', () => {
  assert.equal(say(['GTE', 22], ['GTE', 20], 'operating_margin'), 'Limit changed from 22% to 20%');
  assert.equal(say(['GTE', -2.5], ['LTE', 1e-7], 'roce'), 'Limit changed from at least -2.5% to at most 0%');
  assert.equal(say(['LTE', 60], ['LTE', 45], 'receivable_days'), 'Limit changed from 60 days to 45 days');
  assert.equal(say(['GTE', 1.8e10], ['GTE', 1.9e10], 'revenue', 'Revenue was $19.28 billion. You expected at least $19 billion.'), 'Limit changed from $18 billion to $19 billion');
});
test('never shows an amount without its currency, and is quiet about a changed sentence', () => {
  assert.equal(say(['GTE', 1.8e10], ['GTE', 1.9e10], 'revenue', 'Not available.'), 'Limit changed');
  assert.equal(say(['GTE', 20], ['GTE', 20], 'roce'), null);
});
