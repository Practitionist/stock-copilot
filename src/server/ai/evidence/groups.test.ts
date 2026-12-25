import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { groupIn, PRIVATE_BANKS } from './groups.ts';

const hdfc = [{ id: 'NSE:HDFCBANK' }], infy = [{ id: 'NSE:INFY' }];
it('knows when a question is about all private sector banks', () => {
  for (const [q, about] of [
    ['Can you compare the gross NPA and the net NPA, and also the net interest margins. Compare HDFC Bank with all the other private sector bank peers.', hdfc],
    ['HDFC Bank ka NPA aur NIM sabhi private banks se compare karo', hdfc], ['which private bank has the highest NIM?', []], ['Compare HDFC Bank with its peers', hdfc], ['HDFC Bank vs other banks: bad loans', hdfc],
    ['private sector banks by net NPA', []], ['pvt banks ka CASA dikhao', []], ['Sabse kam NPA kis private bank ka hai?', []], ['Is HDFC Bank better than its rivals on NIM?', hdfc],
  ] as const) assert.equal(groupIn(q, about), PRIVATE_BANKS, q);
});
it('does not read a group into other questions', () => {
  for (const [q, about] of [
    ['Is HDFC Bank a private bank?', hdfc], ['Compare Infosys with its peers', infy], ['How do its peers do?', []], ['Compare HDFC Bank with public sector banks', hdfc], ['HDFC Bank and other PSU banks', hdfc], ['HDFC Bank gross NPA', hdfc], ['Which banks have a high NIM?', []],
  ] as const) assert.equal(groupIn(q, about), null, q);
});
it('has each listed bank of the group once', () => {
  assert.equal(new Set(PRIVATE_BANKS.members).size, 20);
});

describe('peers of another kind', () => {
  it('are not the private banks', () => {
    for (const q of ['Compare its NIM with its PSU peers', 'How does it stand against public sector rivals?', 'its government-owned peers']) assert.equal(groupIn(q, [{ id: 'NSE:HDFCBANK' }]), null, q);
    assert.equal(groupIn('Compare its NIM with its peers', [{ id: 'NSE:HDFCBANK' }])?.id, 'private-banks');
  });
});
