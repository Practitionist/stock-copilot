import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { listFileRows, smallListRows } from './company-rows.ts';
import { compact, rankMatches, slips, type Searchable } from './search-rank.ts';

/**
 * Look-alikes, so a wrong ranking has something wrong to find: longer names that start the same way, the same words on
 * another exchange, funds, US units of Indian companies, and preference shares. Typed by hand, like small-list.ts.
 */
const OTHERS: [id: string, name: string][] = [
  ['NYSE:BAC', 'BANK OF AMERICA CORP /DE/'], ...['B', 'E', 'K', 'L', 'M', 'N'].map((s): [string, string] => [`NYSE:BAC-P${s}`, 'BANK OF AMERICA CORP /DE/']),
  ['NYSE:MS', 'MORGAN STANLEY'], ['NYSE:MS-PA', 'MORGAN STANLEY'], ['NYSE:JNJ', 'JOHNSON & JOHNSON'], ['NYSE:JCI', 'Johnson Controls International plc'], ['NYSE:T', 'AT&T INC.'], ['NYSE:T-PA', 'AT&T INC.'],
  ['NYSE:BRK-A', 'BERKSHIRE HATHAWAY INC'], ['NYSE:BRK-B', 'BERKSHIRE HATHAWAY INC'], ['NYSE:JPM-PC', 'JPMORGAN CHASE & CO'], ['NASDAQ:GOOG', 'Alphabet Inc.'], ['NYSE:COKE', 'Coca-Cola Consolidated, Inc.'],
  ['NYSE:APLE', 'Apple Hospitality REIT, Inc.'], ['NASDAQ:APPN', 'APPIAN CORP'], ['NASDAQ:MSTR', 'MICROSTRATEGY INC'], ['NASDAQ:MCHP', 'MICROCHIP TECHNOLOGY INC'], ['NASDAQ:RELI', 'Reliance Global Group, Inc.'], ['NYSE:RS', 'RELIANCE, INC.'], ['NYSE:TCS', 'Container Store Group, Inc.'],
  ['NYSE:HDB', 'HDFC BANK LTD'], ['NYSE:INFY', 'Infosys Ltd'], ['NYSE:STT', 'STATE STREET CORP'], ['NYSE:LTC', 'LTC PROPERTIES INC'], ['NYSE:MMM', '3M CO'],
  ['NSE:RPOWER', 'Reliance Power Limited'], ['NSE:RIIL', 'Reliance Industrial Infrastructure Limited'], ['NSE:TATATECH', 'Tata Technologies Limited'], ['NSE:TATAPOWER', 'Tata Power Company Limited'], ['NSE:HDFCLIFE', 'HDFC Life Insurance Company Limited'], ['NSE:HDFCAMC', 'HDFC Asset Management Company Limited'],
  ['NSE:LTF', 'L&T Finance Limited'], ['NSE:LTTS', 'L&T Technology Services Limited'], ['NSE:M&MFIN', 'Mahindra & Mahindra Financial Services Limited'], ['NSE:SBILIFE', 'SBI Life Insurance Company Limited'], ['NSE:SBICARD', 'SBI Cards and Payment Services Limited'], ['NSE:SPARC', 'Sun Pharma Advanced Research Company Limited'],
  ['NSE:ITCHOTELS', 'ITC Hotels Limited'], ['NSE:INFIBEAM', 'Infibeam Avenues Limited'], ['BSE:RELIANCE', 'Reliance Industries Limited'], ['BSE:TCS', 'Tata Consultancy Services Limited'],
];
const other = ([id, name]: [string, string]): Searchable => { const [exchange, symbol] = id.split(':'); return { id, symbol, name, country: exchange === 'NSE' || exchange === 'BSE' ? 'IN' : 'US', coverage: false, phase: exchange === 'NSE' ? 2 : exchange === 'BSE' ? 3 : 4, isin: null }; };
const held = ['NASDAQ:AAPL', 'NYSE:JPM'];
const own: Searchable[] = smallListRows().map((r) => ({ ...r, coverage: held.includes(r.id), isin: r.id === 'NSE:RELIANCE' ? 'INE002A01018' : r.isin }));
/** With INSTRUMENT_LIST_SOURCE set to a file, the same searches run against that whole list instead. */
const file = process.env.INSTRUMENT_LIST_SOURCE;
const ALL: Searchable[] = file ? listFileRows(readFileSync(file, 'utf8')).map((r) => ({ ...r, coverage: held.includes(r.id) })) : [...own, ...OTHERS.map(other)];
const first = (q: string) => rankMatches(ALL, q, q.trim().toUpperCase())[0]?.id;

const EXPECTED: [string, string][] = [
  ['jp morgan', 'NYSE:JPM'], ['j.p. morgan', 'NYSE:JPM'], ['JPMorgan Chase', 'NYSE:JPM'], ['appel', 'NASDAQ:AAPL'], ['apple', 'NASDAQ:AAPL'], ['reliance', 'NSE:RELIANCE'], ['relianse industries', 'NSE:RELIANCE'], ['INE002A01018', 'NSE:RELIANCE'],
  ['tcs', 'NSE:TCS'], ['tata consultancy', 'NSE:TCS'], ['hdfc bank', 'NSE:HDFCBANK'], ['hdfc bnak', 'NSE:HDFCBANK'], ['infy', 'NSE:INFY'], ['infosis', 'NSE:INFY'], ['l&t', 'NSE:LT'], ['larsen and toubro', 'NSE:LT'], ['m&m', 'NSE:M&M'], ['mahindra and mahindra', 'NSE:M&M'],
  ['sbi', 'NSE:SBIN'], ['state bank', 'NSE:SBIN'], ['sun pharma', 'NSE:SUNPHARMA'], ['asian paint', 'NSE:ASIANPAINT'], ['itc', 'NSE:ITC'], ['microsft', 'NASDAQ:MSFT'], ['coca cola', 'NYSE:KO'], ['at&t', 'NYSE:T'], ['google', 'NASDAQ:GOOGL'],
  ['bank of america', 'NYSE:BAC'], ['morgan stanley', 'NYSE:MS'], ['johnson & johnson', 'NYSE:JNJ'], ['berkshire', 'NYSE:BRK-A'],
];
describe('what people type finds the company they mean', () => {
  for (const [q, id] of EXPECTED) it(q, () => assert.equal(first(q), id));
  it('finds nothing for nonsense', () => { for (const q of ['%', '"; DROP TABLE instruments; --', 'zzzzqqxx', '...']) assert.equal(first(q), undefined, q); });
  it('puts common stock before preference shares', () => { const ids = rankMatches(ALL, 'bank of america', 'BANK OF AMERICA').map((r) => r.id); assert.ok(ids.length > 5 && !/-P/.test(ids[0])); });
  it('counts slips', () => { assert.deepEqual([slips('appel', 'apple', 2), slips('tcs', 'tcs', 1), slips('abcd', 'wxyz', 2)], [1, 0, 3]); assert.equal(compact('J.P. Morgan & Co'), 'jpmorganco'); });
});
