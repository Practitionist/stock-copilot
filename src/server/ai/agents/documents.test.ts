import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { madeUp, withDocuments } from '../testing/documents.ts';
import { fakeDeps } from '../testing/fixtures.ts';
import { asksWhatWasSaid, documentsOnly, inDocument, saysNothing } from './documents.ts';

const ask = async (question: string, ...ids: string[]) => {
  const docs = ids.map(madeUp), base = fakeDeps();
  return (await documentsOnly({ question, userId: 'u', allowEmbedding: false, instruments: [], documents: docs.map((d) => d.asked) }, fakeDeps({ filings: withDocuments(base.filings, docs) }), 'No AI.')).answer;
};

describe('a document without AI', () => {
  it('shows its own sentences with who says them', async () => {
    const a = await ask('What did they say about margins?', 'call');
    assert.ok(a.sections[0].blocks.some((b) => b.text.startsWith('Ravi Menon, management: "Our operating margin was 14.2%')));
  });
  it('shows the lines of slides', async () => assert.match(JSON.stringify((await ask('What about margins?', 'slides')).sections), /Operating margin of 14\.2%/));
  it('goes through several in order', async () => assert.deepEqual((await ask('margins', 'earlier-call', 'call')).sections.map((s) => s.title.slice(-12)), ['30 June 2026', 'ptember 2026']));
  it('says when nothing is there, also for a question that only names the document', async () => {
    for (const q of ['What about lithium?', 'Should I buy after this call?']) assert.deepEqual(await ask(q, 'call').then((a) => [a.headline, a.sections.length]), ['We found nothing about this in the document.', 0]);
  });
});
describe('reading what was asked and answered', () => {
  it('knows an answer that says nothing was found from one that corrects a claim', () => {
    for (const t of ['The transcript does not mention a dividend.', 'A dividend is not mentioned in the call.', 'The document doesn’t give a figure for debt.'.replace('’', "'")]) assert.ok(saysNothing(t), t);
    for (const t of ['The transcript does not say that margins will fall.', 'Net profit was ₹96 crore.', 'Ravi Menon does not see margins below 14%.']) assert.ok(!saysNothing(t), t);
  });
  it('knows a question about what was said from one for a forecast or advice', () => {
    for (const q of ['Why did management say margins will fall next year?', 'What does the company expect for revenue?', 'What did they say about the outlook?']) assert.ok(asksWhatWasSaid(q), q);
    for (const q of ['Will the share price rise?', 'Should I buy after what they said?', 'Did they say anything that makes it a buy?', 'What will revenue be?']) assert.ok(!asksWhatWasSaid(q), q);
  });
  it('speaks of the document in its gaps', () => assert.equal(inDocument('Not in the sources we have: dividend.'), 'We did not find this in the document: dividend.'));
});
