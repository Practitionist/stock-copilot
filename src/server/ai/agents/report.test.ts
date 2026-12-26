import assert from 'node:assert/strict';
import { it } from 'node:test';
import { worthCharging, type StepResult } from './report.ts';

const good: StepResult = { step: 's', findings: [{ text: 'f', citationIds: ['f1'] }], why: null }, ours: StepResult = { step: 's', findings: [], why: 'the research for it did not finish' }, theirs: StepResult = { ...ours, why: 'it found nothing in our sources', theirs: true };
it('a report counts by the steps that could be expected of us', () => {
  assert.equal(worthCharging(2, [good, good, theirs, theirs, theirs, theirs]), true, 'padded with steps that lead nowhere');
  assert.equal(worthCharging(1, [good, theirs]), true);
  assert.equal(worthCharging(1, [good, ours]), true);
  assert.equal(worthCharging(1, [good, ours, ours]), false, 'our side failed most of it');
  assert.equal(worthCharging(1, [good, ours, ours, theirs]), false);
  assert.equal(worthCharging(0, [theirs]), false, 'nothing was found');
});
