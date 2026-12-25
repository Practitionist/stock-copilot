import assert from 'node:assert/strict';
import { it } from 'node:test';
import { boardTitle } from './title.ts';

const title = (question: string, asked: string[] = [], names = 'Wipro') => boardTitle(question, names, { asked, named: [], risk: false, several: false });
it('a title names every measure asked for, or says how many more there are', () => {
  assert.equal(title('Show revenue, net profit and cash from operations', ['revenue', 'net_income', 'ocf']), 'Wipro: revenue, net profit and cash from operations');
  assert.equal(title('How is its debt?', ['debt_to_equity']), 'Wipro: debt to equity');
  const long = title('Show all of it', ['revenue', 'net_income', 'ocf', 'revenue_growth_yoy', 'net_margin', 'debt_to_equity'], 'Hindustan Petroleum and Bharat Petroleum');
  assert.match(long, /^Hindustan Petroleum and Bharat Petroleum: revenue.* and \d more$/);
  assert.ok(long.length <= 80, String(long.length));
});
it('subjects without a measure are all named, in the order of the question', () => {
  assert.equal(title('Is its profit turning into cash?'), 'Wipro: profit and cash');
  assert.equal(title('What about margins?'), 'Wipro: margins');
});
it('as many subjects as fit are kept, so that boards for different questions differ', () => {
  const names = 'Hindustan Petroleum, Bharat Petroleum, Infosys and Wipro';
  assert.equal(title('Compare growth, returns and cash', [], names), `${names}: growth and returns`);
});
