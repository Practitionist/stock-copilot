import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hrefForQuery, queryFromParams } from './url.ts';

test('a screen survives the trip through the address', () => {
  const query = queryFromParams({ country: 'IN', f: ['roe:GTE:15', 'debt_to_equity:LT:0.5'], sort: 'roe:desc', sector: 'Banks', page: '2' });
  const params = new URL(hrefForQuery(query), 'http://x').searchParams;
  const back = queryFromParams({ country: params.get('country')!, f: params.getAll('f'), sort: params.get('sort')!, sector: params.getAll('sector'), page: params.get('page')! });
  assert.deepEqual(back, query);
});

test('drops what it cannot read instead of guessing', () => {
  const query = queryFromParams({ country: 'XX', f: ['nonsense:GTE:1', 'roe:EQ:1', 'roe:GTE:', 'roe:GTE:abc'], sort: 'roe:sideways', page: '-3' });
  assert.deepEqual([query.country, query.filters.length, query.sort, query.page], ['ALL', 0, undefined, 1]);
});
