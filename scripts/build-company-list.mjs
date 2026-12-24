#!/usr/bin/env node
/**
 * Writes a private company list for INSTRUMENT_LIST_SOURCE:
 *   node scripts/build-company-list.mjs .data/company-list.json [--keep <older list>]
 * US rows come from the SEC's public ticker file. Rows are [symbol, name, isinOrCik, series, exchange, country].
 * --keep carries over the Indian rows of an older list. NSE and BSE do not allow automated downloads, so new Indian
 * listings must come from a licensed vendor's file. Never commit the result.
 *
 * Needs SEC_USER_AGENT naming the site and a shared contact address: the SEC refuses anonymous tools.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';

const SEC_URL = 'https://www.sec.gov/files/company_tickers_exchange.json';
const MIN_EXPECTED = 5000;
const EXCHANGES = { NYSE: 'NYSE', NASDAQ: 'NASDAQ', CBOE: 'AMEX' };

const { values, positionals: [out] } = parseArgs({ options: { keep: { type: 'string' } }, allowPositionals: true });
if (!out) throw new Error('Say where to write the list, for example .data/company-list.json');
const userAgent = process.env.SEC_USER_AGENT?.trim();
if (!userAgent) throw new Error('Set SEC_USER_AGENT to the site name and a shared contact address first.');
const res = await fetch(SEC_URL, { headers: { 'user-agent': userAgent, accept: 'application/json' }, signal: AbortSignal.timeout(30_000) });
if (!res.ok) throw new Error(`The SEC answered with status ${res.status}. Nothing was written.`);
const { fields, data } = await res.json();
const at = Object.fromEntries(['cik', 'name', 'ticker', 'exchange'].map((f) => [f, fields.indexOf(f)]));

const seen = new Set();
const us = [];
for (const row of data) {
  const symbol = String(row[at.ticker] ?? '').trim().toUpperCase();
  const name = String(row[at.name] ?? '').trim();
  const exchange = EXCHANGES[String(row[at.exchange] ?? '').trim().toUpperCase()];
  // Over-the-counter shares, unknown exchanges, warrants, rights and units are left out.
  if (!symbol || !name || !exchange || /-(W|WS|U|R)$/.test(symbol) || seen.has(symbol)) continue;
  seen.add(symbol);
  us.push([symbol, name, `CIK:${String(row[at.cik]).padStart(10, '0')}`, 'EQ', exchange, 'US']);
}
if (us.length < MIN_EXPECTED) throw new Error(`Only ${us.length} US rows (expected at least ${MIN_EXPECTED}). Nothing was written.`);

const india = values.keep ? JSON.parse(await readFile(values.keep, 'utf8')).rows.filter((r) => r[5] === 'IN') : [];
const rows = [...india, ...us].sort((a, b) => a[0].localeCompare(b[0]) || a[4].localeCompare(b[4]));
await writeFile(out, `${JSON.stringify({ fetchedAt: new Date().toISOString(), rows })}\n`);
console.log(`US rows: ${us.length}. Indian rows kept: ${india.length}.`);
