import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { endsDiffer, endsInWords, olderEnd, reportsOf } from './ends.ts';

const at = (name: string, end: string) => ({ name, end });
describe('one date for several figures', () => {
  it('is given only when it is true for all of them', () => {
    assert.equal(endsInWords([at('ROE', '2026-03-31'), at('Revenue', '2026-03-31')]), 'Figures to 31 Mar 2026');
    assert.equal(endsInWords([at('A', '2026-03-31'), at('B', '2026-03-28')]), 'Figures to Mar 2026');
    assert.equal(endsInWords([]), null);
  });
  it('names what ends when, otherwise', () => {
    const mixed = [at('Revenue', '2025-03-31'), at('Net profit', '2025-03-31'), at('ROE', '2026-03-31')];
    assert.equal(endsInWords(mixed), 'Latest figures: ROE to Mar 2026; Revenue and Net profit to Mar 2025');
    assert.equal(endsInWords(mixed, { marked: true }), 'Figures to 31 Mar 2026, except where an older date is shown');
    assert.equal(endsInWords([...'abcdef'].map((n) => at(n, '2025-03-31')).concat(at('g', '2026-03-31'))), 'Latest figures end in Mar 2025 and Mar 2026, depending on the line');
    assert.ok(endsDiffer(mixed.map((m) => m.end)));
  });
  it('marks a figure that is older than the newest of its group', () => {
    const group = ['2025-03-31', '2026-03-31'];
    assert.deepEqual([olderEnd('2025-03-31', group), olderEnd('2026-03-31', group), olderEnd(null, group)], ['Mar 2025', null, null]);
  });
});
it('names each report behind the figures once', () => {
  const page = (n: number) => ({ source: `Annual report 2025-26, Example Bank, page ${n}`, url: `https://example.test/a.pdf#page=${n}` });
  assert.deepEqual(reportsOf([page(4), page(9), { source: 'sec-edgar:companyfacts', url: null }, { source: null }]), [{ label: 'Annual report 2025-26, Example Bank', url: 'https://example.test/a.pdf#page=4' }, { label: 'SEC filings (EDGAR)', url: null }]);
  assert.deepEqual(reportsOf([page(4), page(4)]).map((r) => r.label), ['Annual report 2025-26, Example Bank, page 4']);
});
