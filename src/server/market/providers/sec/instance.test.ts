import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { newestAnnual, toFilings, type Submissions } from './filings.ts';
import { addFacts, factsOfReport } from './instance.ts';
import { companyFactsSchema, normaliseCompanyFacts } from './normalise.ts';

const REF = { accession: '0000000000-26-000001', form: '20-F', filedAt: '2026-06-15' };
const context = (id: string, dates: string, segment = '') => `<context id="${id}"><entity><identifier scheme="x">1</identifier>${segment}</entity><period>${dates}</period></context>`;
const YEAR = '<startDate>2025-04-01</startDate>\n<endDate>2026-03-31</endDate>', END = '<instant>2026-03-31</instant>';
const xml = (facts: string) => `<xbrl>${context('y', YEAR)}${context('e', END)}${context('part', YEAR, '<segment><xbrldi:explicitMember dimension="a">b</xbrldi:explicitMember></segment>')}
  <unit id="inr"><measure>iso4217:INR</measure></unit><unit id="each"><divide><unitNumerator><measure>iso4217:INR</measure></unitNumerator><unitDenominator><measure>xbrli:shares</measure></unitDenominator></divide></unit>${facts}</xbrl>`;

describe('figures attached to one report', () => {
  it('are those of the whole company, with their dates and units', () => {
    const facts = factsOfReport(xml(`<dei:DocumentFiscalYearFocus contextRef="y" id="a">2025</dei:DocumentFiscalYearFocus>
      <ifrs-full:Revenue contextRef="y" decimals="-6" id="b" unitRef="inr">335933000000</ifrs-full:Revenue><ifrs-full:Revenue contextRef="part" decimals="-6" id="c" unitRef="inr">1000000</ifrs-full:Revenue>
      <ifrs-full:Assets contextRef="e" decimals="-6" id="d" unitRef="inr">579346000000</ifrs-full:Assets><ifrs-full:DilutedEarningsLossPerShare contextRef="y" decimals="2" id="f" unitRef="each">51.4</ifrs-full:DilutedEarningsLossPerShare>
      <ifrs-full:Inventories contextRef="e" id="g" unitRef="inr" xsi:nil="true"/>`), REF)['ifrs-full'];
    const filed = { accn: REF.accession, fy: 2025, fp: 'FY', form: '20-F', filed: '2026-06-15' };
    assert.deepEqual(facts, {
      Revenue: { units: { INR: [{ start: '2025-04-01', end: '2026-03-31', val: 335_933_000_000, ...filed }] } }, Assets: { units: { INR: [{ end: '2026-03-31', val: 579_346_000_000, ...filed }] } },
      DilutedEarningsLossPerShare: { units: { 'INR/shares': [{ start: '2025-04-01', end: '2026-03-31', val: 51.4, ...filed }] } },
    });
  });
  it('count in their exact form when a sentence repeats them rounded, whichever comes first', () => {
    const exact = '<ifrs-full:Revenue contextRef="y" decimals="-6" unitRef="inr">335933000000</ifrs-full:Revenue>', rounded = '<ifrs-full:Revenue contextRef="y" decimals="-9" unitRef="inr">336000000000</ifrs-full:Revenue>';
    for (const both of [exact + rounded, rounded + exact]) assert.equal(factsOfReport(xml(both), REF)['ifrs-full'].Revenue.units.INR[0].val, 335_933_000_000);
  });
  it('stand beside the known ones, and never twice', () => {
    const known = companyFactsSchema.parse({ cik: 1, entityName: 'T', facts: { 'ifrs-full': { Assets: { units: { INR: [{ end: '2025-03-31', val: 5, accn: 'old', form: '20-F', filed: '2025-06-01' }] } } } } });
    const more = factsOfReport(xml('<ifrs-full:Assets contextRef="e" decimals="0" unitRef="inr">7</ifrs-full:Assets>'), REF), once = addFacts(known, more);
    assert.deepEqual(once.facts['ifrs-full'].Assets.units.INR.map((f) => f.val), [5, 7]);
    assert.deepEqual([addFacts(once, more), known.facts['ifrs-full'].Assets.units.INR.length], [once, 1]);
  });
  it('are found through the list of filings, which links a reader to a page and never to that file', () => {
    const sub = (primaryDocument: string): Submissions => ({ name: 'T', filings: { recent: { accessionNumber: ['0001193125-26-270520', '0000950170-25-091925'], filingDate: ['2026-06-15', '2025-07-01'], reportDate: ['2026-03-31', '2025-03-31'], form: ['20-F', '20-F'], primaryDocument: [primaryDocument, 'old.htm'], items: ['', ''] } } });
    const url = 'https://www.sec.gov/Archives/edgar/data/1067491/000119312526270520/infy-20260331_htm.xml';
    for (const name of ['infy-20260331.htm', 'infy-20260331_htm.xml']) assert.equal(newestAnnual('0001067491', sub(name))?.url, url);
    assert.equal(newestAnnual('0001067491', sub('')), null);
    const [recorded] = toFilings('0001067491', sub('infy-20260331_htm.xml'), '2026-12-25');
    assert.deepEqual([recorded.hasDocument, /-index\.htm$/.test(recorded.sourceUrl)], [false, true]);
  });
});

it('Infosys: a later report’s opening equity, which includes other owners, does not replace the owners’ equity', () => {
  const dir = new URL('../../../../../tests/fixtures/sec/CIK0001067491/', import.meta.url), text = (f: string) => readFileSync(new URL(f, dir), 'utf8');
  const facts = addFacts(companyFactsSchema.parse(JSON.parse(text('companyfacts.json'))), factsOfReport(text('infy-20260331_htm.xml'), { accession: '0001193125-26-270520', form: '20-F', filedAt: '2026-06-15' }));
  const equity = new Map(normaliseCompanyFacts(facts, { lender: false, indianFiler: true }).map((s) => [s.periodEnd.slice(0, 4), s.items.shareholdersEquity! / 1e6]));
  // "Total equity attributable to equity holders of the Company" in the reports of 2022 to 2026. With other owners it is 9,994, 9,224 and 10,605.
  assert.deepEqual(['2022', '2023', '2024', '2025', '2026'].map((y) => equity.get(y)), [9_941, 9_172, 10_559, 11_205, 9_786]);
});
