import assert from 'node:assert/strict';
import test from 'node:test';
import { layoutQuote } from './quote-layout.ts';

const TABLE = 'Net sales (dollars in millions):\n2026 | Change | 2025\nEurope | 127,604 | 15% | 111,032\nGreater China | 82,378 | 28% | 64,377';
test('years stand over their numbers, not over the row names', () => {
  const [intro, t] = layoutQuote(TABLE);
  assert.equal(intro.kind, 'text');
  assert.ok(t.kind === 'table');
  assert.deepEqual(t.head, ['', '2026', 'Change', '2025']);
  assert.ok(t.rows.every((r) => r.cells.length === t.head!.length));
});
test('a heading that cannot be lined up is not used as one', () => {
  const [t] = layoutQuote('2026 | 2025\nEurope | 127,604 | 15% | 111,032');
  assert.ok(t.kind === 'table' && t.head === null);
});
test('only the shown sentence is highlighted, inside its context', () => {
  const text = 'Before it. Sales fell in Europe. After it.\nNext line.';
  const [first, second] = layoutQuote(text, ['Sales fell in Europe.']);
  assert.ok(first.kind === 'text' && second.kind === 'text');
  assert.deepEqual(first.segments, [{ text: 'Before it. ', marked: false }, { text: 'Sales fell in Europe.', marked: true }, { text: ' After it.', marked: false }]);
  assert.equal(second.segments[0].marked, false);
  // Across lines, and a table row.
  assert.deepEqual(layoutQuote(TABLE, ['Greater China | 82,378 | 28% | 64,377']).flatMap((b) => (b.kind === 'table' ? b.rows.map((r) => r.marked) : [])), [false, true]);
  assert.ok(layoutQuote(text, ['After it.\nNext line.']).every((b) => b.kind === 'text' && b.segments.at(-1)!.marked));
});
