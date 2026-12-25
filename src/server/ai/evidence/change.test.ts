import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { askedChange, changeYears, wantsFall } from './change.ts';

const HELD = [2022, 2023, 2024, 2025, 2026].flatMap((y) => Array.from({ length: 7 }, () => y));
const span = (q: string, held = HELD) => { const a = askedChange(q); return a && { way: a.way, ...changeYears(a, held) }; };
describe('a question about how a group moved', () => {
  it('reads the direction and the years', () => {
    for (const [q, way, from, to] of [
      ['Which of these banks improved its net NPA the most since 2022?', 'better', 2022, 2026], ['Which bank’s NIM fell the most over 3 years?', 'down', 2023, 2026],
      ['Whose bad loans worsened the most since FY23?', 'worse', 2023, 2026], ['Which private bank reduced gross NPA the most between 2022 and 2025?', 'down', 2022, 2025],
      ['whose NIM rose the most from FY24 to FY26', 'up', 2024, 2026], ['How has the net NPA of each changed in the last three years?', 'any', 2023, 2026],
      ['kis bank ka NPA 2022 se sabse zyada kam hua?', 'down', 2022, 2026], ['pichhle saal se kiska NIM ghata', 'down', 2025, 2026], ['Which has cleaned up its bad loans the most?', 'better', 2022, 2026],
      ['Whose NPAs came down the most in the last year?', 'down', 2025, 2026], ['Net NPA kisne sabse zyada sudhara teen saal mein', 'better', 2023, 2026],
    ] as const) assert.deepEqual(span(q), { way, from, to }, q);
  });
  it('takes the nearest year we hold when the asked one is older', () => { assert.deepEqual(span('Which improved NPA the most since 2015?'), { way: 'better', from: 2022, to: 2026 }); });
  it('is not every question with a year in it', () => {
    for (const q of ['Net NPA of private banks over 5 years', 'Which bank had the lowest gross NPA in 2024?', 'Compare HDFC Bank with its peers on NIM', 'Gross Non-Performing Advances and Net Non-Performing Advances of every private bank',
      'Why are we not able to see the gross non-performing assets, the net non-performing assets, and the net interest margins of the bank, with it being compared for similar metrics with all other private sector banks and also shown visually in a chart form? The bank is HDFC Bank.']) assert.equal(askedChange(q), null, q);
  });
  it('knows which end was asked about', () => {
    assert.equal(wantsFall('better', 'net_npa'), true); assert.equal(wantsFall('better', 'nim'), false); assert.equal(wantsFall('worse', 'nim'), true); assert.equal(wantsFall('down', 'nim'), true); assert.equal(wantsFall('up', 'net_npa'), false); assert.equal(wantsFall('any', 'net_npa'), true);
  });
  it('gives up when there are not two years to compare', () => { assert.equal(changeYears(askedChange('Which improved the most?')!, [2026, 2026, 2026]), null); });
});
