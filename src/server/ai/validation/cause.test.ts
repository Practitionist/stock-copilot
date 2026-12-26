import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { checkText, type EvidenceIndex } from './answer.ts';
import { findCauseProblems } from './cause.ts';

// Made up in the shape of a real answer on a call: the abbreviation is a pay rise, and purchases are named elsewhere.
const said = ['The reason why we had a drop of 120 basis points is number one, the impact of KSB we had, it is coming into this quarter. Second, the investments that we are making in AI and in deals. Third, some of the acquisitions that we made are now going into execution. So that is the impact we had on the margins.'];
const ok = (t: string, p = said) => assert.deepEqual(findCauseProblems(t, p, ['Asha Rao']), [], t);
const bad = (t: string, p = said) => assert.ok(findCauseProblems(t, p, ['Asha Rao']).length > 0, t);

describe('a cause', () => {
  it('that nobody gave is refused, although its words stand elsewhere in the passage', () => {
    bad('Asha Rao said the drop of 120 basis points came from the impact of an acquisition now coming into the quarter, investments in AI and in deals.');
    bad('The margin fell because of the impact of acquisitions.');
    bad('The margin fell due to salary increases.');
    bad('Asha Rao gave the reasons as weak demand and investments in AI.');
  });
  it('in the words of the speaker passes, also with the abbreviation as it stands', () => {
    ok('Asha Rao said the drop of 120 basis points came from the impact of KSB, investments in AI and in deals, and some acquisitions going into execution.');
    ok('The reasons for the drop were the impact of KSB and investments in deals.');
    ok('The fall came from higher copper prices.', ['The fall came from higher copper prices.']);
    ok('Asha Rao said the drop was because of "the impact of KSB we had".');
    ok('Sales grew 4% in the quarter.');
  });
  it('is checked in answers about a person’s documents', () => {
    const e = (aboutDocuments: boolean): EvidenceIndex => ({ facts: new Map(), passages: new Map([['p1', { id: 'p1', text: said[0] }]]), aboutDocuments });
    const kinds = (docs: boolean) => checkText({ where: 'x', text: 'The drop came from the impact of the acquisitions.', citationIds: ['p1'], requireCitation: true }, e(docs)).map((i) => i.kind);
    assert.deepEqual([kinds(true), kinds(false)], [['unsupported_claim'], []]);
  });
});
