import assert from 'node:assert/strict';
import test from 'node:test';
import { changes, depositStory, marginStory, salesStory } from './stories.ts';

const periods = [2022, 2023, 2024, 2025].map((y) => ({ label: `Year to Mar ${y}`, short: String(y) }));
test('each sentence follows the figures in both directions', () => {
  assert.equal(depositStory({ name: 'HDFC Bank', total: [100, 120, 150, 180], share: [48, 44, 38, 35], periods }), 'HDFC Bank’s deposits rose 80% since 2022. The share in low-cost accounts fell from 48.0% to 35.0%.');
  assert.match(depositStory({ name: 'HDFC Bank', total: [100, 120, 150, 90], share: [30, 44, 38, 35], periods })!, /fell 10%.*rose from 30\.0%/);
  assert.equal(salesStory({ name: 'Infosys', revenue: [100, 1, 1, 150], profit: [10, 1, 1, 9], periods }), 'Infosys’ sales rose 50% since 2022. Its net profit fell 10%.');
  assert.equal(marginStory({ name: 'Apple', margin: [40, 41, 42, 44], label: 'gross margin', periods }), 'Apple keeps more of each sale than in 2022: its gross margin rose from 40.0% to 44.0%.');
});
test('no sentence when a figure it needs is missing', () => {
  assert.equal(depositStory({ name: 'X', total: [1, 2, 3, null], share: [1, 2, 3, 4], periods }), null);
  assert.equal(salesStory({ name: 'X', revenue: [1, 2, 3, 4], profit: [-1, 2, 3, 4], periods }), null);
  assert.equal(marginStory({ name: 'X', margin: [null, null, null, 4], label: 'm', periods }), null);
});
test('changes lists each time a reason flipped, newest first, across a gap', () => {
  const reason = { label: 'a', limit: 40, holds: 'above' as const, unit: 'percent' as const, values: [44, null, 38, 41] };
  assert.deepEqual(changes([reason]).map((c) => [c.at, c.to, c.value]), [[3, 'holds', 41], [2, 'broken', 38]]);
  assert.deepEqual(changes([{ ...reason, values: [44, 45, 46, 47] }]), []);
});
