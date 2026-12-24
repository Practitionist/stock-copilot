import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { InstrumentRef } from '../../contracts/index.ts';
import { parseAmount, parseHoldingsCsv } from './csv.ts';
import { buildPortfolioView, type HoldingInput } from './view.ts';

describe('broker files', () => {
  it('reads a Zerodha Kite export', () => {
    const { format, rows } = parseHoldingsCsv('"Instrument","Qty.","Avg. cost","LTP","Invested","Cur. val","P&L","Net chg.","Day chg."\n"BAJAJ-AUTO","2","8,150.50","9000","16301","18000","1699","10","0"\n"IDEA-BE","100","12.5","10","1250","1000","-250","-20","0"');
    assert.equal(format, 'zerodha-kite');
    assert.deepEqual(rows.map((r) => [r.symbol, r.quantity, r.avgCost, r.error]), [['BAJAJ-AUTO', 2, 8150.5, null], ['IDEA', 100, 12.5, null]]);
  });
  it('reads a Groww export below the client details, by ISIN', () => {
    const { format, rows } = parseHoldingsCsv('Name,Someone\nUnique Client Code,123\n\nHoldings statement for stocks as on 01-12-2026\nStock Name,ISIN,Quantity,Average buy price,Buy value,Closing price,Closing value,Unrealised P&L\nTITAN COMPANY LIMITED,INE280A01028,45,3210,144450,3300,148500,4050\nTotal,,45,,,,,');
    assert.equal(format, 'groww');
    assert.deepEqual(rows, [{ line: 6, symbol: 'TITAN COMPANY LIMITED', isin: 'INE280A01028', quantity: 45, avgCost: 3210, typed: { quantity: '45', avgCost: '3210' }, error: null }]);
  });
  it('reads a Zerodha Console export and generic or tab-separated files', () => {
    assert.equal(parseHoldingsCsv('Client ID,AB1\nSymbol,ISIN,Sector,Quantity Available,Average Price\nTCS,INE467B01029,IT,3,3500').format, 'zerodha-console');
    assert.deepEqual(parseHoldingsCsv('Ticker\tQuantity\tAvg Buy Price\nMSFT\t5\t$410.00').rows[0], { line: 2, symbol: 'MSFT', isin: null, quantity: 5, avgCost: 410, typed: { quantity: '5', avgCost: '$410.00' }, error: null });
  });
  it('never takes a total cost for a price per share', () => assert.equal(parseHoldingsCsv('Symbol,Quantity,Cost Basis\nMSFT,5,2050').rows[0].error, 'The average price is missing.'));
  it('reports bad rows and files instead of guessing', () => {
    assert.deepEqual(parseHoldingsCsv('Symbol,Qty,Avg price\nA,abc,1\nB,-2,1\nC,1,').rows.map((r) => r.error !== null), [true, true, true]);
    assert.match(parseHoldingsCsv('hello,world\n1,2').error ?? '', /column names/);
  });
  it('parses amounts with Indian or western commas and a currency sign, and nothing else', () => {
    assert.deepEqual(['1,23,456.50', '1,234,567', '1,000', '₹ 500', '₹1,500.25', 'Rs. 12', '$410', '.5', '-3'].map(parseAmount), [123456.5, 1234567, 1000, 500, 1500.25, 12, 410, 0.5, -3]);
    assert.deepEqual(['', '1e5', '12abc', '1,5', '1.234,50', '(12)', '1,23,45'].map(parseAmount), [null, null, null, null, null, null, null]);
  });
  it('names what is wrong in the cell', () => {
    const errors = parseHoldingsCsv('Symbol,Qty,Avg price\nA,abc,1\nB,-2,1\nC,1,\nD,=B2*2,1\nE,0,1\nF,1,"1,5"').rows.map((r) => r.error);
    assert.deepEqual(errors, ['The quantity “abc” is not a number.', 'The quantity is -2. It must be above zero.', 'The average price is missing.', 'The quantity is a formula, “=B2*2”. Save the file with values instead of formulas.', 'The quantity is 0. It must be above zero.', 'The average price “1,5” is not a number.']);
    assert.equal(parseHoldingsCsv('Symbol,Qty,Avg price\nA,abc,1').rows[0].typed.quantity, 'abc');
  });
  it('refuses a line with more values than the file has columns, instead of reading 3,150.00 as 3', () => {
    const read = (csv: string) => parseHoldingsCsv(csv).rows.map((r) => [r.symbol, r.quantity, r.avgCost, r.error === null]);
    assert.deepEqual(read('symbol,quantity,average price\nTITAN,10,3,150.00\nINFY,1,200,000\nTCS,3,"3,150.00"\nLT,1,2,\nITC,4,5'), [['TITAN', null, null, false], ['INFY', null, null, false], ['TCS', 3, 3150, true], ['LT', 1, 2, true], ['ITC', 4, 5, true]]);
    assert.match(parseHoldingsCsv('symbol,quantity,average price\nTITAN,10,3,150.00').rows[0].error!, /4 values, but the file has 3 columns.*quotation marks/);
  });
  it('marks a line whose quotation mark never closes and still reads the lines after it', () => {
    const read = (csv: string) => parseHoldingsCsv(csv).rows.map((r) => [r.line, r.symbol, r.quantity, r.error?.slice(0, 16) ?? null]);
    const bad = [3, 'INFY', null, 'A quotation mark'];
    assert.deepEqual(read('Symbol,Qty,Avg price\nTITAN,1,1\n"INFY,2,2\nTCS,3,3'), [[2, 'TITAN', 1, null], bad, [4, 'TCS', 3, null]]);
    // The next line's own quotation mark must not be taken for the missing one.
    assert.deepEqual(read('Symbol,Qty,Avg price\nTITAN,1,1\n"INFY,2,2\n"TCS",3,3\nLT,4,4'), [[2, 'TITAN', 1, null], bad, [4, 'TCS', 3, null], [5, 'LT', 4, null]]);
    assert.deepEqual(read('Symbol,Qty,Avg price\n"A ""B""\nC",2,2\nTCS,3,3'), [[2, 'A "B"\nC', 2, null], [4, 'TCS', 3, null]]);
  });
  it('explains an empty file and an Excel file with a CSV name', () => {
    assert.match(parseHoldingsCsv('  \n').error!, /file is empty/);
    for (const text of ['PK\u0003\u0004\u0014\u0000', '\uFFFD\uFFFD\u0011\u0000', '<html><table>']) assert.match(parseHoldingsCsv(text).error!, /Excel file.*CSV/);
    assert.match(parseHoldingsCsv('Symbol,Qty,Avg price').error!, /no holdings/);
  });
});

const company = (id: string, currency: 'INR' | 'USD', sector: string | null): InstrumentRef => ({ id, exchange: 'X', symbol: id, name: id, country: currency === 'INR' ? 'IN' : 'US', currency, entityType: 'GENERAL', sector, coverage: true });
const hold = (id: string, currency: 'INR' | 'USD', quantity: number, close: number | null, thesisStatus: string | null = null): HoldingInput => ({ id, instrument: company(id, currency, 'Tech'), quantity, avgCost: 100, price: close === null ? null : { close, date: '2026-12-01' }, thesisStatus });
const view = (holdings: HoldingInput[], fx: { rate: number; asOf: string } | null) => buildPortfolioView({ id: 'p', name: 'P', baseCurrency: 'INR', fx, holdings });

describe('portfolio view', () => {
  it('converts with a real rate only', () => {
    const holdings = [hold('A', 'INR', 10, 200), hold('B', 'USD', 1, 20)];
    const withRate = view(holdings, { rate: 90, asOf: '2026-12-18' });
    assert.deepEqual([withRate.totalBase, withRate.pricedCount, withRate.fxAsOf], [3800, 2, '2026-12-18']);
    const without = view(holdings, null);
    assert.deepEqual([without.totalBase, without.pricedCount, without.fxAsOf], [2000, 1, null]);
    assert.equal(without.holdings.find((h) => h.id === 'B')?.weightPct, null);
    assert.ok(without.dataGaps.some((g) => /exchange rate/.test(g)));
  });
  it('gives no total when nothing can be priced', () => {
    const v = view([hold('A', 'INR', 10, null)], null);
    assert.deepEqual([v.totalBase, v.holdings[0].value, v.holdings[0].gainPct, v.bySector], [null, null, null, []]);
    assert.match(v.dataGaps[0], /No licensed price for A/);
  });
  it('states facts and never advice', () => {
    const v = view([hold('A', 'INR', 10, 200, 'BROKEN'), hold('B', 'INR', 10, 100), hold('C', 'INR', 10, 50), hold('D', 'INR', 10, 50)], null);
    assert.equal(v.observations[0], 'A is the largest holding, at 50.0% of the portfolio.');
    assert.ok(v.observations.includes('3 of 4 holdings have no saved thesis.'));
    assert.doesNotMatch(v.observations.join(' '), /\b(buy|sell|hold|reduce|should|trim|exit|rebalance)\b/i);
  });
});
