import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { MetricPoint, RedFlag } from '../../contracts/company.ts';
import { newsOf, stateOf, type Known } from './news.ts';

const TODAY = '2026-12-26', US = 'Annual report filed in the US (Form 20-F), US GAAP accounts';
const p = (key: string, year: number, value: number | null, over: Partial<MetricPoint> = {}): MetricPoint => ({ key, periodType: 'ANNUAL', periodEnd: `${year}-03-31`, value, currency: /revenue$|net_income/.test(key) ? 'INR' : null, status: value === null ? 'INSUFFICIENT_DATA' : 'OK', reason: null, formulaVersion: 'x', provenance: { source: 'Annual report', sourceUrl: `https://example.com/${year}.pdf`, asOf: `${year}-03-31`, licence: 'PUBLIC' }, ...over });
const flag = (rule: string, year: number): RedFlag => ({ id: `${rule}:ANNUAL:${year}-03-31`, severity: 'WATCH', title: 'Cash has lagged profit', explanation: 'Why.', metricKeys: ['net_income'], periodEnd: `${year}-03-31` });
const known = (over: Partial<Known> = {}): Known => ({
  instrument: { id: 'NSE:A', exchange: 'NSE', symbol: 'A', name: 'Alpha Limited', entityType: 'GENERAL' }, checks: [], filings: [], unread: null, reasons: [], said: [],
  points: [p('revenue', 2025, 1000e7), p('revenue', 2024, 800e7), p('net_income', 2025, 100e7), p('net_income', 2024, 100.1e7), p('roe', 2025, 12), p('roe', 2024, 20), p('operating_margin', 2025, 15.2), p('operating_margin', 2024, 15)], ...over,
});
const kinds = (k: Known, base: Known | null) => newsOf(k, base && stateOf(base), TODAY).items.map((i) => i.kind);

describe('what is new about a company', () => {
  it('is the newest year against the one before on a first visit, with what moved and by how much', () => {
    const { items: [year], first } = newsOf(known(), null, TODAY);
    assert.equal(first, true);
    assert.deepEqual(year!.moves!.map((m) => m.text), ['₹1,000 crore, up 25.0% from ₹800 crore', '12.0%, down 8.0 points from 20.0%']);
    assert.match(year!.when!, /2025, against the year to .*2024/);
    assert.equal(year!.source!.url, 'https://example.com/2025.pdf');
  });
  it('puts bad loans and the margin of a bank first when they moved, however large the rest is', () => {
    const bank = (gross: number, margin: number) => known({ instrument: { ...known().instrument, entityType: 'BANK' }, points: [p('revenue', 2025, 1000e7), p('revenue', 2024, 500e7), p('net_income', 2025, 100e7), p('net_income', 2024, 50e7), p('casa', 2025, 34.1), p('casa', 2024, 44.8), p('gross_npa', 2025, gross), p('gross_npa', 2024, 1.33), p('net_npa', 2025, 0.38), p('net_npa', 2024, 0.43), p('nim', 2025, margin), p('nim', 2024, 3.5)] });
    const moves = (k: Known) => newsOf(k, null, TODAY).items[0]!.moves!;
    assert.deepEqual(moves(bank(1.15, 3.35)).map((m) => m.key), ['gross_npa', 'net_npa', 'nim', 'revenue']);
    assert.deepEqual(moves(bank(1.15, 3.35)).slice(0, 2).map((m) => m.text), ['1.15%, down 0.18 points from 1.33%', '0.38%, down 0.05 points from 0.43%']);
    assert.deepEqual(moves(bank(1.3, 3.52)).map((m) => m.key), ['net_npa', 'revenue', 'net_income', 'casa'], 'those that barely moved stay out');
    assert.equal(moves(bank(1.3, 3.52))[3]!.text, '34.1%, down 10.7 points from 44.8%');
  });
  it('names the page of each measure when they stand on different ones', () => {
    const on = (page: number) => ({ provenance: { source: `Annual report, page ${page}`, sourceUrl: null, asOf: '2025-03-31', licence: 'PUBLIC' as const } });
    const [year] = newsOf(known({ points: [p('revenue', 2025, 1000e7, on(472)), p('revenue', 2024, 800e7), p('gross_npa', 2025, 1.15, on(400)), p('gross_npa', 2024, 1.33)] }), null, TODAY).items;
    assert.deepEqual([year!.source, year!.moves!.map((m) => m.source?.name)], [null, ['Annual report, page 400', 'Annual report, page 472']]);
    assert.ok(newsOf(known(), null, TODAY).items[0]!.moves!.every((m) => !('source' in m)), 'one source is said once');
  });
  it('is nothing when nothing came after what was shown', () => assert.deepEqual(kinds(known(), known()), []));
  it('is a new year once it is there, also when only some of its measures are', () => {
    const later = known({ points: [...known().points, p('roe', 2026, 16)] });
    const { items } = newsOf(later, stateOf(known()), TODAY);
    assert.deepEqual([items.length, items[0]!.moves!.map((m) => m.key)], [1, ['roe']]);
    const all = known({ points: [...later.points, p('revenue', 2026, 1500e7)] });
    assert.deepEqual(newsOf(all, stateOf(later), TODAY).items[0]!.moves!.map((m) => m.key), ['revenue'], 'and what was shown already is not said again');
  });
  it('never sets years against each other that were made by different rules', () => {
    const mixed = known({ points: [p('roe', 2025, 12), p('roe', 2024, 20, { provenance: { source: US, sourceUrl: null, asOf: '2024-03-31', licence: 'PUBLIC' } })] });
    const [year] = newsOf(mixed, null, TODAY).items;
    assert.deepEqual(year!.moves, []);
    assert.match(year!.text!, /different accounting rules/);
    const merged = known({ points: [p('revenue', 2025, 1000e7, { breaks: [{ end: '2025-03-31', text: 'Not like for like: a merger.', items: null, partYear: true }] }), p('revenue', 2024, 800e7, { breaks: [{ end: '2025-03-31', text: 'Not like for like: a merger.', items: null, partYear: true }] })] });
    const [one] = newsOf(merged, null, TODAY).items;
    assert.deepEqual([one!.moves, one!.text], [[], 'Not like for like: a merger.']);
  });
  it('is a check that is newly raised, not one that a new year keeps raised, and one that went with newer figures', () => {
    const newer = [...known().points, p('roe', 2026, 16)];
    assert.deepEqual(kinds(known({ checks: [flag('cash', 2025)] }), known()), ['check']);
    assert.deepEqual(kinds(known({ checks: [flag('cash', 2026)], points: newer }), known({ checks: [flag('cash', 2025)] })), ['year']);
    const gone = newsOf(known({ points: newer }), stateOf(known({ checks: [flag('cash', 2025)] })), TODAY).items;
    assert.match(gone[1]!.title, /no longer raised: cash has lagged profit/);
    // Figures that went missing prove nothing.
    assert.deepEqual(kinds(known(), known({ checks: [flag('cash', 2025)] })), []);
  });
  it('is a reason that stopped holding or holds again, once', () => {
    const r = (holds: boolean) => [{ claimId: 'c', thesisId: 't', text: 'ROE stays above 15%', holds, explanation: 'ROE was 12%.', checkedAt: null, source: null }];
    assert.deepEqual([kinds(known({ reasons: r(false) }), known({ reasons: r(true) })), kinds(known({ reasons: r(false) }), known({ reasons: r(false) })), kinds(known({ reasons: r(true) }), known({ reasons: r(false) })), kinds(known({ reasons: r(true) }), null)], [['reason'], [], ['reason'], ['year']]);
  });
  it('is a filing after the last one, and a report we have not read is said in its place', () => {
    const f = (filedAt: string, type = 'QUARTERLY_REPORT') => ({ title: 'Q', filedAt, sourceUrl: 'https://example.com/q', source: 'The filing itself', type });
    assert.deepEqual(kinds(known({ filings: [f('2026-11-01'), f('2026-08-01')] }), known({ filings: [f('2026-08-01')] })), ['filed']);
    const report = { ...f('2026-11-01'), title: 'Annual report 20-F, period ended 2026-03-31' };
    assert.equal(newsOf(known({ filings: [report] }), stateOf(known()), TODAY).items[0]!.title, 'New filing: Annual report 20-F, period ended Mar 2026');
    assert.deepEqual(kinds(known({ filings: [f('2024-01-01')] }), null), ['year'], 'an old one is no news on a first visit');
    const unread = { filed: '2026-03-31', held: '2025-03-31' };
    assert.deepEqual(kinds(known({ filings: [f('2026-11-01', 'ANNUAL_REPORT')], unread }), known()), ['unread']);
    assert.deepEqual(kinds(known({ filings: [f('2026-11-01', 'ANNUAL_REPORT')], unread }), known({ filings: [f('2026-11-01', 'ANNUAL_REPORT')], unread })), []);
  });
  it('is what a company said and later reported, and never keeps the words', () => {
    const said = [{ mark: 'abc', subject: 'Revenue growth', result: 'Below the range', said: '4% to 6%', reported: '3.1%', due: '2026-03-31', filingId: 'f' }];
    const n = newsOf(known({ said }), stateOf(known()), TODAY);
    assert.match(n.items[0]!.title, /Revenue growth: below the range the company gave/);
    assert.ok(!/Revenue growth|3\.1/.test(JSON.stringify(n.state)));
    assert.deepEqual(kinds(known({ said }), known({ said })), []);
  });
  it('says when there are no figures, and gives no advice', () => {
    assert.deepEqual([newsOf(known({ points: [] }), null, TODAY).noFigures, newsOf(known(), null, TODAY).noFigures], [true, false]);
    assert.doesNotMatch(JSON.stringify(newsOf(known({ checks: [flag('cash', 2025)] }), null, TODAY)), /\b(?:buy|sell|hold on|urgent|act now)\b/i);
  });
});
