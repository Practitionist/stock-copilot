import assert from 'node:assert/strict';
import test from 'node:test';
import { isinNote } from './isin.ts';
import { securityTypes } from './security-type.ts';

const at = (id: string, name: string, coverage = false) => ({ id, symbol: id.split(':')[1]!, name, country: id.startsWith('NSE') ? 'IN' as const : 'US' as const, coverage });
test('securities with one name are told apart', () => {
  const jpm = 'JPMorgan Chase & Co';
  const types = securityTypes([at('NYSE:JPM', jpm, true), at('NYSE:JPM-PC', jpm), at('NYSE:AMJB', jpm), at('NYSE:VYLD', jpm)]);
  assert.deepEqual([...types], [['NYSE:JPM-PC', 'Preference share'], ['NYSE:AMJB', 'Exchange-traded note'], ['NYSE:VYLD', 'Exchange-traded note']]);
});
test('a type is said only when it is known', () => {
  const t = 'AT&T Inc.';
  assert.deepEqual([...securityTypes([at('NYSE:TBB', t), at('NYSE:T', t), at('NYSE:T-PA', t)])], [['NYSE:TBB', 'Another security of this company'], ['NYSE:T-PA', 'Preference share']]);
  assert.deepEqual([...securityTypes([at('NYSE:BRK-B', 'Berkshire'), at('NYSE:SPY', 'SPDR S&P 500 ETF Trust')]).values()], ['Class B share', 'ETF']);
  assert.equal(securityTypes([at('NSE:BAJAJ-AUTO', 'Bajaj Auto'), at('NSE:TCS', 'Tata Consultancy Services')]).size, 0);
});
test('a search by ISIN that finds nothing says why', () => {
  assert.match(isinNote(' us0378331005 ')!, /US ISIN.*paid licence.*name or symbol/);
  assert.match(isinNote('INE467B01029')!, /do not have a company/);
  for (const q of ['apple', 'RELIANCE', 'TATACONSULTANCY']) assert.equal(isinNote(q), null);
});
