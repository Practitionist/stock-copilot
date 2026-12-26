import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { copiesOf, redactSource, SOURCE_DELETED } from './redact.ts';

const cite = (id: string, filingId: string) => ({ type: 'passage', id, filingId, filingTitle: 'A call', page: 1, section: null, quote: 'words of the call', provenance: { source: 'upload', sourceUrl: null, asOf: 'unknown', licence: 'USER' } });
const saved = (outcome: string, headline: string, headlineCitationIds: string[], blocks: { text: string; citationIds: string[] }[], citations = [cite('p1', 'gone'), cite('p2', 'kept')]) => ({ type: 'answer', outcome, citations, answer: { headline, headlineCitationIds, sections: [{ title: 'What the filings say', blocks }], gaps: [], followUps: [] } });
const source = { filingId: 'gone', title: '', text: '' };
const NOTHING = 'We found nothing about this in the document.', REASON = 'None of your documents reports this period. Add its results or its call.', RESTS = 'Dearer copper is what hurt the pumps business most.';

describe('what is looked for elsewhere once a document is deleted', () => {
  it('is never a sentence of our own code, which stands in answers about other documents too', () => {
    const removed = new Set<string>();
    redactSource(saved('FACTS_ONLY', NOTHING, [], [{ text: `"${RESTS}"`, citationIds: ['p1'] }, { text: REASON, citationIds: [] }]), source, { used: true, removed });
    assert.deepEqual([...removed], [`"${RESTS}"`]);
  });
  it('is what a model wrote with the document, cited or not', () => {
    const removed = new Set<string>(), free = 'The plant in the north is likely to close soon.';
    redactSource(saved('VERIFIED', RESTS, ['p1'], [{ text: free, citationIds: [] }, { text: 'Sales of the other company rose in the year.', citationIds: ['p2'] }]), source, { used: true, removed });
    assert.deepEqual(copiesOf(removed).sort(), [RESTS, free].sort());
  });
});
describe('an answer that also used a document deleted earlier', () => {
  it('loses what rested on that one as well', () => {
    const old = saved('VERIFIED', 'The first call spoke of copper.', ['p1'], [{ text: 'A secret of the first call.', citationIds: ['p1'] }, { text: 'A line of the second.', citationIds: ['p2'] }, { text: 'A line of the third.', citationIds: ['p3'] }], [cite('p1', 'deleted'), cite('p2', 'gone'), cite('p3', 'kept')]);
    const text = JSON.stringify(redactSource(old, source, { used: true }));
    assert.doesNotMatch(text, /copper|secret|second/);
    assert.match(text, /A line of the third/);
    assert.ok(text.includes(SOURCE_DELETED));
  });
});
