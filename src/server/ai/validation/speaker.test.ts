import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { findSpeakerProblems, type Spoken } from './speaker.ts';

const cfo: Spoken = { text: 'We do not see margins below 14% this year. Copper is covered at fixed prices.', speaker: { name: 'Ravi Menon', role: 'management' } };
const analyst: Spoken = { text: 'It looks to me that margins will drop to 10% next year because copper is still rising.', speaker: { name: 'Karan Vora', role: 'analyst' } };
const unknown: Spoken = { text: 'The margin in the pump business was 31% in my view.', speaker: { name: 'Unlisted Person', role: null } };
const everyone = [cfo.speaker, analyst.speaker, unknown.speaker];
const ok = (text: string, ...cited: Spoken[]) => assert.deepEqual(findSpeakerProblems(text, cited, everyone), [], text);
const bad = (text: string, ...cited: Spoken[]) => assert.ok(findSpeakerProblems(text, cited, everyone).length > 0, text);

describe('whose words they are', () => {
  it('refuses an analyst’s words given as the company’s', () => {
    bad('Management said margins will drop to 10% next year.', analyst);
    bad('Margins will drop to 10% next year.', analyst);
    bad('The company expects "margins will drop to 10% next year".', analyst, cfo);
    bad('Ravi Menon said margins will drop to 10% next year.', analyst, cfo);
    bad('Management told analysts that margins will drop to 10%.', analyst);
  });
  it('accepts them when the answer says that an analyst said so', () => {
    ok('An analyst said margins would drop to 10% next year.', analyst);
    ok('Karan Vora asked whether margins will drop to 10%.', analyst);
    ok('An analyst thought margins would drop to 10%. Ravi Menon said they would not go below 14% this year.', analyst, cfo);
    ok('Asked about a drop to 10%, management said it does not see margins below 14%.', analyst, cfo);
  });
  it('refuses management’s words given to an analyst or to another person', () => {
    bad('An analyst said margins would not go below 14%.', cfo);
    bad('Karan Vora said "We do not see margins below 14% this year".', cfo);
    ok('In reply to an analyst, management said it does not see margins below 14%.', cfo);
    ok('Management does not see margins below 14% this year.', cfo);
    ok('Margins are not seen below 14% this year.', cfo);
  });
  it('does not turn an unknown speaker into management', () => {
    bad('Management put the margin in the pump business at 31%.', unknown);
    ok('Unlisted Person put the margin in the pump business at 31%.', unknown);
  });
});
