import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseH10 } from './fx';
import { parseSymbol } from './instruments';
import { latestPeriods } from './metrics';
import { mapStatements } from './providers/india-vendor/schema';
import { assertSecUrl } from './providers/sec/client';
import { archiveUrl, toEvents, toFilings } from './providers/sec/filings';
import { entityTypeFromSic, sectorFromSic } from './providers/sec/sic';

describe('symbols', () => {
  it('reads the usual ways of writing one', () => {
    assert.deepEqual(parseSymbol('TITAN.NS'), { exchange: 'NSE', symbol: 'TITAN' });
    assert.deepEqual(parseSymbol(' nse:m&m '), { exchange: 'NSE', symbol: 'M&M' });
    assert.deepEqual(parseSymbol('BRK.B'), { exchange: null, symbol: 'BRK.B' });
  });
});

describe('SEC addresses', () => {
  it('accepts only https on the two SEC hosts', () => {
    assert.equal(assertSecUrl('https://www.sec.gov/Archives/x.htm').hostname, 'www.sec.gov');
    for (const bad of ['http://www.sec.gov/x', 'https://www.sec.gov.evil.test/x', 'https://evil.test/?www.sec.gov', 'https://user:pw@www.sec.gov/x', 'https://www.sec.gov:8443/x', 'http://169.254.169.254/latest', 'file:///etc/passwd', 'nonsense'])
      assert.throws(() => assertSecUrl(bad), Error, bad);
  });
  it('builds document links', () => assert.equal(archiveUrl('0000320193', '0000320193-26-000026', 'a.htm'), 'https://www.sec.gov/Archives/edgar/data/320193/000032019326000026/a.htm'));
});

describe('SEC submissions', () => {
  const recent = { accessionNumber: ['a-1', 'a-2', 'a-3', 'a-4'], filingDate: ['2026-11-03', '2026-10-30', '2020-01-02', '2026-09-01'], reportDate: ['2026-09-26', '2026-10-29', '2020-01-01', ''], form: ['10-K', '8-K', '8-K', '4'], primaryDocument: ['k.htm', 'e.htm', 'old.htm', 'f.xml'], items: ['', '2.02,9.01,4.01', '2.02', ''] };
  const sub = { name: 'X', sic: '3571', sicDescription: 'c', filings: { recent } };
  it('keeps reports, drops insider forms and old current reports', () => assert.deepEqual(toFilings('1', sub, '2026-12-24').map((f) => f.externalId), ['a-1', 'a-2']));
  it('turns known item numbers into events', () => assert.deepEqual(toEvents('1', sub, '2026-12-24').map((e) => [e.type, e.date]), [['RESULTS', '2026-10-29'], ['AUDITOR_CHANGE', '2026-10-29']]));
  it('classifies lenders and sectors by industry code', () => {
    assert.deepEqual([6021, 6141, 6331, 7372].map(entityTypeFromSic), ['BANK', 'NBFC', 'INSURER', 'GENERAL']);
    assert.deepEqual([7372, 6021, 2834, 9999].map(sectorFromSic), ['Technology', 'Financials', 'Health care', null]);
  });
});

describe('latest period', () => {
  const m = (periodEnd: string, status: 'OK' | 'INSUFFICIENT_DATA') => ({ key: 'roe', periodType: 'QUARTER' as const, periodEnd, status });
  it('skips a newer empty period but not by more than a year', () => {
    assert.equal(latestPeriods([m('2026-06-30', 'OK'), m('2026-09-30', 'INSUFFICIENT_DATA')]).get('roe|QUARTER'), '2026-06-30');
    assert.equal(latestPeriods([m('2023-06-30', 'OK'), m('2026-09-30', 'INSUFFICIENT_DATA')]).get('roe|QUARTER'), '2026-09-30');
  });
});

describe('India vendor mapping (assumed format)', () => {
  const row = { basis: 'consolidated', period: 'annual', periodEnd: '2026-03-31', fiscalLabel: 'FY2026', currency: 'INR', unitMultiplier: 1e7, revision: 1, publishedAt: '2026-05-10', sourceUrl: null, lines: { revenue_from_operations: 250, diluted_eps: 12.5, shares_outstanding: 4000, inventories: null, made_up_line: 9 } };
  it('scales money but not per-share figures or share counts, and ignores unknown lines', () => {
    const [s] = mapStatements({ data: [row] }, 'v');
    assert.deepEqual(s.items, { revenue: 2_500_000_000, eps: 12.5, sharesOutstanding: 4000, inventory: null });
  });
  it('puts revisions in order and rejects a malformed answer', () => {
    assert.deepEqual(mapStatements({ data: [{ ...row, revision: 2 }, row] }, 'v').map((s) => s.source), ['v (revision 1)', 'v (revision 2)']);
    assert.throws(() => mapStatements({ data: [{ ...row, lines: { revenue_from_operations: '250' } }] }, 'v'));
  });
});

describe('Federal Reserve H.10', () => {
  const page = (title: string, rows: string) => `<table title="Historical Rates for the ${title}"><thead><th>Date</th><th>Rate</th></thead>${rows}</table>`;
  const row = (d: string, r: string) => `<tr><th id="r1"> ${d} </th><td>   ${r}  </td></tr>`;
  it('reads dates and rates and skips holidays', () => assert.deepEqual(parseH10(page('Indian Rupee', row('17-DEC-26', '92.2900') + row('18-DEC-26', 'ND') + row('3-JAN-00', '43.5500'))), [{ date: '2026-12-17', rate: 92.29 }, { date: '2000-01-03', rate: 43.55 }]));
  it('refuses another currency or an impossible rate', () => {
    assert.throws(() => parseH10(page('Japanese Yen', row('17-DEC-26', '150.0'))));
    assert.throws(() => parseH10(page('Indian Rupee', row('17-DEC-26', '0.0108'))));
  });
});
