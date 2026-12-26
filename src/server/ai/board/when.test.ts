import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BANK, EXAMPLE, US } from '../testing/fixtures.ts';
import { newBoard } from '../../../lib/board/rules.ts';
import { companiesToDraw } from './when.ts';

const ids = (question: string, over: Partial<Parameters<typeof companiesToDraw>[0]> = {}) => companiesToDraw({ question, named: [EXAMPLE], known: [EXAMPLE, BANK, US], board: null, cited: [EXAMPLE.id], quotes: false, ...over }).map((c) => c.id);

describe('whether rules draw what an answer left undrawn', () => {
  it('draws for a question about figures', () => {
    for (const q of ['What was the ROCE of Example Industries?', 'How is Example doing?', 'Example Industries ka margin batao', 'Example Industries kaisi company hai? Simple mein samjhao', 'Any red flags in the accounts of Example Industries?', 'Example Industries ka net profit ka chart bana do', 'Write a full report on the margins of Example Industries']) assert.deepEqual(ids(q), [EXAMPLE.id], q);
    assert.deepEqual(ids('Gross NPA aur net NPA batao', { named: [BANK], cited: [BANK.id] }), [BANK.id]);
    assert.deepEqual(ids('Compare the ROCE and say which is the better run book'), [EXAMPLE.id], 'an order to say is no document');
    assert.deepEqual(ids('How much debt does it have?', { named: [BANK], cited: [BANK.id] }), [BANK.id]);
  });
  it('takes the company from the figures of the answer when the words name none', () => {
    assert.deepEqual(ids('uska ROCE?', { named: [] }), [EXAMPLE.id]);
    assert.deepEqual(ids('And the year before that?', { named: [] }), [], 'no measure and no company');
  });
  it('draws only companies we have, and only when the answer gives a figure of one', () => {
    assert.deepEqual(ids('Compare the ROCE of both', { named: [EXAMPLE, { ...US, coverage: false }] }), [EXAMPLE.id]);
    assert.deepEqual(ids('What was the ROCE?', { cited: [] }), []);
    assert.deepEqual(ids('What was the ROCE?', { cited: [US.id] }), []);
    assert.deepEqual(ids('What was the ROCE?', { named: [{ ...EXAMPLE, coverage: false }] }), []);
  });
  it('never draws for a question about a document or about what a word means', () => {
    for (const q of ['What does my note say about the margins of Example Industries?', 'What did management say about margins?', 'Mera uploaded document ROCE ke baare mein kya kehta hai?', 'What does the annual report mention about debt?', 'What does ROCE mean for Example Industries?', 'Example ka ROCE matlab kya?', 'ROCE kya hota hai?', 'How is ROCE calculated?', 'Explain what net margin is']) assert.deepEqual(ids(q), [], q);
    for (const q of ['Who are the clients of Example Industries?', 'That is not from Example Industries. Check it again.']) assert.deepEqual(ids(q), [], q);
    assert.deepEqual(ids('How is Example Industries doing? It is the bank I mean, on ROCE.'), [EXAMPLE.id], '"I mean" is not a question of meaning');
  });
  it('leaves the board alone when asked to', () => {
    for (const q of ['What is the ROCE? Do not change the board', 'ROCE batao, board mat badlo', 'ROCE batao, chart nahi chahiye', 'Just tell me the ROCE, no charts please', 'ROCE without a chart', 'charts ko mat chhedna, bas ROCE batao', "Give the ROCE but don't touch anything", 'ROCE and leave the charts as they are', 'Net margin batao. Operating margin nahi chahiye.']) assert.deepEqual(ids(q), [], q);
  });
  it('adds to a board that is there only what it does not show yet, and never does half of an order about it', () => {
    const board = { ...newBoard(''), companyIds: [EXAMPLE.id], blocks: [{ id: 'b1', type: 'tiles' as const, metricKeys: ['roce'] }] };
    assert.deepEqual(ids('What was its ROCE?', { board }), []);
    assert.deepEqual(ids('And its net margin?', { board, named: [] }), [EXAMPLE.id]);
    assert.deepEqual(ids('What was the ROCE of the bank?', { board, named: [BANK], cited: [BANK.id] }), [], 'a bank has no ROCE');
    assert.deepEqual(ids('What was the ROE of the bank?', { board, named: [BANK], cited: [BANK.id] }), [BANK.id]);
    assert.deepEqual(ids('margin wale chart ko table bana do', { board }), []);
    assert.deepEqual(ids('How is Example doing?', { board }), []);
  });
});
