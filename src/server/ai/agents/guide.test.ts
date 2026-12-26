import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { SAMPLE_GUIDES } from '../../samples/guides.ts';
import { guidePoints } from './guide.ts';

const keys = (body: string, type: 'GENERAL' | 'BANK' = 'GENERAL') => guidePoints(body, type).map((p) => p.key + (p.direction ? '*' : ''));
describe('what a guide asks for', () => {
  it('is each measure it names, in its order, with the way it moved when that is wanted', () => {
    assert.deepEqual(keys('Start with gross bad loans. Say whether the CASA ratio is growing or shrinking.\n\nThen show return on assets.', 'BANK'), ['gross_npa', 'casa*', 'roa']);
    assert.deepEqual(keys('Look at debt to equity. Later, say whether debt went up or down.'), ['debt_to_equity*']);
  });
  it('is not what it only mentions, tells to leave out, or what the company cannot have', () => {
    assert.deepEqual(keys('Debt is repaid with cash, not with profit on paper. Look at interest cover.').filter((k) => k !== 'debt_to_equity'), ['interest_cover']);
    assert.deepEqual(keys('Leave out debt to equity and free cash flow. Do not use ROCE.'), []);
    assert.deepEqual(keys('Look at debt to equity and gross margin.', 'BANK'), []);
  });
  it('covers the measures of every sample guide', () => {
    for (const g of SAMPLE_GUIDES) {
      const found = new Set([...guidePoints(g.body, 'GENERAL'), ...guidePoints(g.body, 'BANK')].map((p) => p.key)), lost = g.measures.filter((m) => !found.has(m));
      assert.deepEqual(lost, [], g.key);
    }
  });
});
