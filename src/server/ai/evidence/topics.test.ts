import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { inAskedOrder, topicMetrics } from './topics.ts';
import { groupIn } from './groups.ts';

const asked = (q: string) => inAskedOrder(q, topicMetrics(q, 'BANK').asked);
const ALL = ['gross_npa', 'net_npa', 'nim'];
const OWNER = 'Why are we not able to see the gross non-performing assets, the net non-performing assets, and the net interest margins of the bank, with it being compared for similar metrics with all other private sector banks and also shown visually in a chart form? The bank is HDFC Bank.';

describe('the measures of a lender in the words people use', () => {
  it('finds all three, in order, however they are written', () => {
    for (const q of [
      OWNER,
      'gross non performing assets, net non performing assets and NIM of HDFC Bank against all private banks',
      'Gross nonperforming loans, net nonperforming loans, net interest margin: HDFC Bank vs private peers',
      'GNPA, NNPA and NIMs of all private banks',
      'GNPAs / NNPAs / NIM for HDFC Bank and its peers',
      'Show gross and net NPAs and net interest margins for private sector banks',
      'gross & net non-performing assets plus interest margins of HDFC Bank and other private banks',
      'gross/net NPA and NIM, all private banks please',
      'HDFC Bank ka gross NPA, net NPA aur net interest margin baaki private banks se compare karke chart dikhao',
      'I was reading the annual report over the weekend and got a bit lost, but what I really want, for my own understanding, is how the bank does on Gross Non-Performing Advances and also Net Non-Performing Advances, and then of course the Net Interest Margin, next to every other private sector bank, ideally as a picture. It is HDFC Bank I mean.',
      'gross bad loans, net bad loans and net interest margin of private banks',
      'Gross NPA ratio, Net NPA ratio, NIM %: rank the private banks',
    ]) assert.deepEqual(asked(q), ALL, q);
  });

  it('reads one of them as that one alone', () => {
    for (const [q, keys] of [
      ['Which of these banks improved its net NPA the most since 2022?', ['net_npa']],
      ['Net non-performing assets of private banks', ['net_npa']], ['NNPA trend', ['net_npa']], ['net bad loans over 3 years', ['net_npa']],
      ['Which bank has the lowest gross non-performing assets?', ['gross_npa']], ['Stressed assets of private banks', ['gross_npa']], ['stressed loans at Axis', ['gross_npa']],
      ['Which private banks have the most bad loans?', ['gross_npa']], ['non-performing asset levels', ['gross_npa']], ['NPAs of private banks', ['gross_npa']],
      ['kis bank ka doobta karz sabse kam hai', ['gross_npa']], ['kharab loan kitna hai', ['gross_npa']], ['byaj margin kitna hai', ['nim']],
      ['Which has the best interest margins?', ['nim']],
    ] as const) assert.deepEqual(asked(q), [...keys], q);
  });

  it('takes nothing for a measure that is not one', () => {
    for (const q of ['Is the bank performing well?', 'What assets does HDFC Bank have?', 'Which assets are performing?']) assert.deepEqual(asked(q).filter((k) => ALL.includes(k)), [], q);
  });

  it('hears the group in the question of the owner', () => {
    assert.equal(groupIn(OWNER, [{ id: 'NSE:HDFCBANK' }])?.id, 'private-banks');
  });
});
