import assert from 'node:assert/strict';
import { it } from 'node:test';
import type { ScenarioAssumption, ScenarioMeasure } from '../../../contracts/scenario.ts';
import { firstMeasure, readBox, sentence, withBox } from './draft.ts';

const a = (key: string, now: number | null, own?: number): ScenarioAssumption => ({ key, label: key, plain: '', min: -50, max: 100, main: true, now: { value: now, origin: 'REPORTED', how: '', reason: null }, used: { value: own ?? now, origin: own === undefined ? 'REPORTED' : 'YOURS' } }) as ScenarioAssumption;
const [growth, margin, capex] = [a('revenueGrowth', 5.73), a('operatingMargin', 21.12, 18), a('capex', null)];

it('keeps only what differs from the accounts', () => {
  assert.deepEqual([readBox(growth, '−5 %').own, readBox(growth, '5.73').own, readBox(growth, ' ').own, readBox(capex, '4.5%').own], [-5, null, null, 4.5]);
  assert.deepEqual(withBox({ operatingMargin: 18 }, 'capex', 4.5), { operatingMargin: 18, capex: 4.5 });
  assert.deepEqual(withBox({ operatingMargin: 18, capex: 4.5 }, 'capex', null), { operatingMargin: 18 });
});
it('asks again instead of guessing', () => {
  assert.match(readBox(growth, 'lots').error!, /Enter a number/);
  assert.match(readBox(margin, '101').error!, /from −50 to 100/);
});
it('says the scenario in one line', () => {
  assert.equal(sentence({ operatingMargin: 18, revenueGrowth: 12 }, 3), 'Revenue grows 12% a year, operating margin 18%, for 3 years');
  assert.equal(sentence({ loanGrowth: -2.5 }, 1), 'Loans fall 2.5% a year, for 1 year');
  assert.equal(sentence({ revenueGrowth: 0 }, 2), 'Revenue stays level, for 2 years');
  assert.equal(sentence({}, 3), 'Nothing changed yet, so it carries on as now for 3 years');
});
it('opens on the measure that moved', () => {
  const m = (key: string, now: number, yours: number) => ({ key, unit: 'currency', now: [now], yours: [yours] }) as ScenarioMeasure;
  assert.equal(firstMeasure([m('revenue', 1, 1), m('operatingProfit', 1, 1), m('freeCashFlow', 1, 2)]).key, 'freeCashFlow');
  assert.equal(firstMeasure([m('revenue', 1, 2), m('operatingProfit', 1, 2)]).key, 'operatingProfit');
  assert.equal(firstMeasure([m('revenue', 1, 1), m('operatingProfit', 1, 1)]).key, 'revenue');
});
