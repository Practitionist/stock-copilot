import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readDocument } from '../../filings/read/read.ts';
import { madeUp, testDocument, withDocuments } from '../testing/documents.ts';
import { fakeDeps } from '../testing/fixtures.ts';
import { asksWhatWasSaid, documentsOnly, inDocument, preciseGaps, saysNothing, unsorted } from './documents.ts';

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
  it('finds a short and plain sentence of somebody’s own note, also one about sales', async () => {
    const memo = testDocument('memo', readDocument([{ page: 1, lines: ['Private memo', 'Revenue in FY2025 was 512 crore rupees.', 'The Pune plant opens in March.'] }], '2026-12-25'));
    const about = async (question: string) => JSON.stringify((await documentsOnly({ question, userId: 'u', allowEmbedding: false, instruments: [], documents: [memo.asked] }, fakeDeps({ filings: withDocuments(fakeDeps().filings, [memo]) }), 'No AI.')).answer);
    for (const q of ['What does the memo say about revenue in FY2025?', 'revenue']) assert.match(await about(q), /512 crore/, q);
    assert.match(await about('What about the Pune plant?'), /opens in March/);
    assert.match(await about('What about lithium?'), /found nothing/);
    // On a call the small talk stays out: "after" is not "Afterwards".
    const talk = testDocument('talk', readDocument([{ page: 1, lines: ['Example Pumps Limited', 'Q2 FY27 Earnings Conference Call', 'Asha Rao - Chief Executive Officer: Afterwards, the operator will open the line for questions.', 'Moderator: Welcome.', 'Karan Vora: Thank you.', 'Karan Vora: Any news?', 'Asha Rao: Sales were good.'] }], '2026-12-25'));
    assert.equal(talk.asked.type, 'TRANSCRIPT');
    for (const question of ['Should I buy after this call?', 'What about sales?']) assert.equal((await documentsOnly({ question, userId: 'u', allowEmbedding: false, instruments: [], documents: [talk.asked] }, fakeDeps({ filings: withDocuments(fakeDeps().filings, [talk]) }), 'No AI.')).answer.sections.length, 0, question);
  });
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
  it('names exactly what is missing when the document gives the measure itself', () => {
    const passages = new Map([['p1', { text: 'EBIT margin was 15.0%. Revenue growth was 20%.' }]]), of = (question: string, gap: string) => preciseGaps([gap], { input: { question }, ledger: { passages, companies: new Map([['x', { id: 'x', name: 'Example Pumps Limited', country: 'IN' }]]) } } as never);
    assert.deepEqual(of('What revenue growth or margin guidance did they give?', 'Not in the sources we have: revenue growth.'), ['Not in the sources we have: guidance on revenue growth.']);
    assert.deepEqual(of('What margin guidance did they give?', 'Not in the sources we have: margin for Example Pumps.'), ['Not in the sources we have: guidance on margin for Example Pumps.']);
    assert.deepEqual(of('What was the margin?', 'Not in the sources we have: margin.'), []);
    for (const kept of ['Not in the sources we have: margin guidance.', 'Not in the sources we have: margin by region.', 'Not in the sources we have: dividend.', 'Not in the sources we have: debt.']) assert.deepEqual(of('Any guidance on it?', kept), [kept]);
  });
  it('does not sort what a document says into good and bad', () => {
    const b = (text: string) => ({ text, citationIds: ['p1'] }), a = { headline: 'h', headlineCitationIds: [], gaps: [], followUps: [], sections: [{ title: 'Evidence that supports the company', blocks: [b('1')] }, { title: 'Evidence to worry about', blocks: [b('We expect growth of 8% to 10%.')] }, { title: 'Cash', blocks: [b('3')] }] };
    assert.deepEqual(unsorted(a).sections.map((s) => [s.title, s.blocks.length]), [['What the filings say', 2], ['Cash', 1]]);
  });
  it('speaks of the document in its gaps', () => assert.equal(inDocument('Not in the sources we have: dividend.'), 'We did not find this in the document: dividend.'));
});
