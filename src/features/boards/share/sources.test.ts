import assert from 'node:assert/strict';
import { it } from 'node:test';
import type { ResolvedBlock } from '../../../contracts/board.ts';
import { collectSources } from './sources.ts';

const from = (sourceUrl: string, asOf: string, source = 'sec-edgar:companyfacts') => ({ source, sourceUrl, asOf, licence: 'PUBLIC' });
const block = (id: string, companyIds: string[], data: unknown) => ({ id, companyIds, data }) as ResolvedBlock;

it('numbers each source once, in the order of the board, and links to the newest report', () => {
  const { list, of } = collectSources([
    block('b1', ['A', 'B'], { tiles: [{ companyId: 'A', series: { history: [{ provenance: from('https://x/25', '2025-03-31') }, { provenance: from('https://x/24', '2024-03-31') }] } }, { companyId: 'B', series: { history: [{ provenance: from('https://y/25', '2025-12-31') }] } }] }),
    block('b2', ['A'], { line: { provenance: from('https://x/26', '2026-03-31') } }),
    block('b3', [], { quotes: [{ type: 'passage', filingId: 'f', filingTitle: 'Alpha report', page: 12, provenance: from('https://x/f', '2025-05-01') }] }),
    block('b4', [], { text: 'Mine', citations: [] }), block('b5', ['A'], null),
  ], new Map([['A', 'Alpha'], ['B', 'Beta']]));
  assert.deepEqual(list, [
    { n: 1, title: 'Alpha: SEC filings (EDGAR)', url: 'https://x/26', detail: 'Mar 2024 to Mar 2026' }, { n: 2, title: 'Beta: SEC filings (EDGAR)', url: 'https://y/25', detail: 'Dec 2025' },
    { n: 3, title: 'Alpha report', url: 'https://x/f', detail: 'page 12, May 2025' },
  ]);
  assert.deepEqual([...of.values()], [[1, 2], [1], [3], [], []]);
});
