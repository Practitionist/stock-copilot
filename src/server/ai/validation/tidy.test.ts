import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Answer } from '../../../contracts/copilot.ts';
import { tidyDraft } from './tidy.ts';

const draft = (headline: string, blocks: [string, string[]][] = [], ids = ['f1']): Answer => ({ headline, headlineCitationIds: ids, sections: blocks.length ? [{ title: 'Cash', blocks: blocks.map(([text, citationIds]) => ({ text, citationIds })) }] : [], gaps: [], followUps: [] });
const headline = (text: string, drawn = false, ids = ['f1']) => tidyDraft(draft(text, [], ids), { drawn }).headline;

describe('tidying a draft', () => {
  it('takes out a yes or no and keeps the claim', () => {
    for (const [from, to] of [
      ['Yes, Infosys earned 1.38.', 'Infosys earned 1.38.'], ['No, bad loans rose.', 'Bad loans rose.'], ['Yes. Bad loans rose.', 'Bad loans rose.'], ['Yes — bad loans rose.', 'Bad loans rose.'], ['Yes, definitely, bad loans rose.', 'Bad loans rose.'], ['Haan ji, bad loans rose.', 'Bad loans rose.'], ['Nahi, bad loans rose.', 'Bad loans rose.'], ['Bad loans rose. Yes, they did.', 'Bad loans rose. They did.'],
    ]) assert.equal(headline(from), to);
  });
  it('leaves other sentences as they are', () => { for (const t of ['No figure is available.', 'No. 1 in cables.', 'Not all loans were repaid.', 'Yesterday sales rose.', 'Sure-shot is not a word we use.', 'Sales of Dr. Reddy’s rose.']) assert.equal(headline(t), t); });
  it('leaves the board to our own code, but only when this run drew on it', () => {
    for (const t of ['The board now shows 10 years.', 'The margin chart is now a table.', 'The what-if on the board uses your own assumption and is not a forecast.', 'Your what-if is on the board.', 'I added the figures to the board.']) { assert.equal(headline(t, true), '', t); assert.equal(headline(t), t); }
    assert.equal(headline('The board now shows 10 years. ROCE was 21.4%.', true), 'ROCE was 21.4%.');
    assert.equal(headline('The board has approved a new plant.', true, ['p1']), 'The board has approved a new plant.');
    assert.equal(headline('The company sells chart paper.', true), 'The company sells chart paper.');
  });
  it('leaves quoted words as they are', () => {
    for (const t of ['The report says "Costs fell. Yes, profit rose."', 'The report says “No, the board now shows ten members.”']) for (const drawn of [false, true]) assert.equal(headline(t, drawn), t);
    assert.equal(headline('Yes, the report says "Yes, profit rose."'), 'The report says "Yes, profit rose."');
  });
  it('knows that a sentence can end with Ltd.', () => {
    assert.equal(headline('ROCE was 21.4% at Example Industries Ltd. The board now shows 10 years.', true), 'ROCE was 21.4% at Example Industries Ltd.');
    assert.equal(headline('Sales of Dr. Reddy’s rose. The board now shows 10 years.', true), 'Sales of Dr. Reddy’s rose.');
  });
  it('uses the first sentence that is left, and makes one sentence an answer', () => {
    const a = tidyDraft(draft('The board now shows 10 years.', [['The chart is on the board.', ['f1']], ['ROCE was 21.4%.', ['f2']]]), { drawn: true });
    assert.deepEqual([a.headline, a.headlineCitationIds, a.sections], ['ROCE was 21.4%.', ['f2'], [{ title: 'Cash', blocks: [{ text: 'ROCE was 21.4%.', citationIds: ['f2'] }] }]]);
    assert.equal(tidyDraft(draft('ROCE was 21.4%.'), { drawn: false }).sections[0].blocks[0].text, 'ROCE was 21.4%.');
    assert.deepEqual(tidyDraft(draft('Nothing.', [], []), { drawn: false }).sections, []);
  });
});

it('writes how many companies there are as a word, and leaves figures and quotes alone', () => {
  const said = (text: string) => tidyDraft({ headline: text, headlineCitationIds: ['f1'], sections: [], gaps: [], followUps: [] }, { drawn: false }).headline;
  assert.equal(said('Alpha had the lowest NIM of the 7 private banks, at 3.5%.'), 'Alpha had the lowest NIM of the seven private banks, at 3.5%.');
  assert.equal(said('It has 7 branches and says "of the 7 banks".'), 'It has 7 branches and says "of the 7 banks".');
});
