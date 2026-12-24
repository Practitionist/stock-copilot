import assert from 'node:assert/strict';
import { test } from 'node:test';
import { amountCurrency, screenQuerySchema, type ScreenQuery } from '../../contracts/screener.ts';
import { parseScreenByRules } from '../../server/ai/screen/rules.ts';
import { hrefForQuery, queryFromParams } from './url.ts';
import { amountInWords, readRows, toRows, withCurrency, withMarket, type Row } from './units.ts';

const amount = (over: Partial<Row> = {}): Row => ({ id: 0, metricKey: 'revenue', operator: 'GT', value: '', currency: 'INR', ...over });
const run = (rows: Row[], country: ScreenQuery['country']) => { const r = readRows(rows, country); if ('error' in r) throw new Error(r.error); return r; };
/** Through the address and back, as the page does it. */
const throughUrl = (q: ScreenQuery) => { const p = new URL(hrefForQuery(q), 'http://x').searchParams; return queryFromParams({ country: p.get('country') ?? undefined, currency: p.get('currency') ?? undefined, f: p.getAll('f') }); };

test('revenue above $100bn stays $100bn, whichever order the market is chosen in', () => {
  for (const before of ['ALL', 'US', 'IN'] as const) for (const after of ['US', null] as const) {
    const { query } = parseScreenByRules('revenue above $100bn', before);
    // Infosys is Indian and reports in dollars, so a dollar amount does not shut India out.
    assert.deepEqual([query.country, query.currency], before === 'US' ? ['US', undefined] : ['ALL', 'USD']);
    const rows = after ? withMarket(toRows(query), after) : toRows(query);
    assert.deepEqual([rows[0].value, rows[0].currency, amountInWords(rows[0])], ['100000', 'USD', '$100 billion']);
    assert.equal(run(rows, after ?? query.country).filters[0].value, 1e11);
  }
});
test('every amount survives every market and address round trip exactly', () => {
  const values = [1, 7, 0.07, 1.1, 33.33, 99.99, 100, 1234.5, 0.000001, 4095, 65535.75, 1e5, 123456.789, 9999999, 1e8, -42.42, ...Array.from({ length: 400 }, (_, i) => Number(((i * 7919.137) % 100000).toFixed(i % 6)))];
  for (const v of values) for (const [currency, country, scale] of [['INR', 'IN', 7], ['USD', 'US', 6]] as const) {
    const typed = v.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 20 });
    let rows = [amount({ value: typed, currency })];
    for (const market of ['US', 'ALL', 'IN', 'ALL', country] as const) rows = withMarket(rows, market);
    const read = run(rows, country);
    assert.equal(read.filters[0].value, Number(`${typed}e${scale}`), typed);
    const back = throughUrl(screenQuerySchema.parse({ country, filters: read.filters }));
    assert.deepEqual([toRows(back)[0].value, toRows(back)[0].currency], [typed, currency]);
    assert.equal(run(toRows(back), back.country).filters[0].value, read.filters[0].value);
  }
});
test('typed text gives the same amount as the form for many units', () => {
  const cases: [string, number, 'IN' | 'US'][] = [['$1 trillion', 1e12, 'US'], ['$2.5bn', 2.5e9, 'US'], ['US$750 million', 7.5e8, 'US'], ['$500m', 5e8, 'US'], ['100 billion dollars', 1e11, 'US'], ['₹500 crore', 5e9, 'IN'], ['Rs. 2 lakh crore', 2e12, 'IN'], ['1,00,000 crore', 1e12, 'IN'], ['50 thousand crore', 5e11, 'IN'], ['5 hundred crore', 5e9, 'IN'], ['75 lakh rupees', 7.5e6, 'IN'], ['₹100 billion', 1e11, 'IN']];
  for (const [text, value, country] of cases) for (const market of ['ALL', 'IN', 'US'] as const) {
    const { query, notUnderstood } = parseScreenByRules(`revenue above ${text}`, market);
    assert.deepEqual([amountCurrency(query), query.country, query.filters[0]?.value, notUnderstood], [country === 'IN' ? 'INR' : 'USD', market === country ? country : 'ALL', value, []], `${text} from ${market}`);
    assert.equal(run(toRows(query), query.country).filters[0].value, value, text);
  }
});
test('an old address without a market keeps its full amount until a currency is chosen', () => {
  const [row] = toRows(queryFromParams({ f: 'revenue:GT:100000000000' }));
  assert.deepEqual([row.value, row.currency], ['100000000000', null]);
  assert.match((readRows([row], 'ALL') as { error: string }).error, /Choose rupees or dollars/);
  assert.equal(run([withCurrency(row, 'USD')], 'ALL').filters[0].value, 1e11);
  assert.equal(run(withMarket([row], 'IN'), 'IN').filters[0].value, 1e11);
});
test('both markets works with one currency, says so, and refuses a mix', () => {
  for (const market of ['ALL', 'IN'] as const) {
    const usd = run([amount({ value: '5', currency: 'USD' })], market);
    assert.equal(usd.currency, 'USD');
    assert.match(usd.note!, /Only companies whose accounts are in dollars.*do not convert/);
  }
  assert.deepEqual(run([amount({ value: '5', currency: 'USD' })], 'US'), { filters: [{ metricKey: 'revenue', operator: 'GT', value: 5e6 }], note: null });
  assert.match((readRows([amount({ value: '5' }), amount({ id: 1, value: '5', currency: 'USD' })], 'ALL') as { error: string }).error, /not both/);
  assert.match((readRows([amount({ value: '5' })], 'US') as { error: string }).error, /in rupees, but the market is United States/);
  assert.equal(run([amount({ metricKey: 'fcf', value: '0' })], 'ALL').currency, undefined);
});
