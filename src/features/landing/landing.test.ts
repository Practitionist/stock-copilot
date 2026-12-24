import assert from 'node:assert/strict';
import test from 'node:test';
import { checkIntegrity } from '../../server/finance/integrity.ts';
import type { StatementItems } from '../../contracts/metrics.ts';
import { safeCallbackUrl } from '../../server/auth/callback-url.ts';
import { EXAMPLE_PAGE } from './example-page.ts';
import { carriedQuestion, QUESTION_MAX, startPath } from './questions.ts';
import { arrived, nextStep, START, type Playing } from './replay-steps.ts';

test('a typed question survives sign-up unchanged, whatever is in it', () => {
  const asked = 'How did R&D + debt change at Dr. Reddy’s? 50% #1 "x"';
  const path = startPath(`  ${asked}  `, false);
  const callback = new URL(path, 'http://localhost').searchParams.get('callbackUrl');
  assert.equal(safeCallbackUrl(callback, ''), callback);
  assert.equal(carriedQuestion(callback), asked);
  assert.equal(new URL(startPath(asked, true), 'http://localhost').searchParams.get('q'), asked);
});
test('without a question it is a plain sign-up, and a long one is cut', () => {
  assert.deepEqual([startPath('  ', false), startPath(null, true)], ['/signup', '/ask']);
  assert.equal(carriedQuestion(startPath('a'.repeat(900), true))?.length, QUESTION_MAX);
  assert.deepEqual([carriedQuestion('/billing?q=x'), carriedQuestion('/ask?q='), carriedQuestion(null)], [null, null, null]);
});
test('the replay types, then shows each change, then ends', () => {
  const seen: Playing[] = [];
  let now: Playing | null = START, total = 0;
  while (now) { seen.push(now); const step = nextStep(now, 5, 2); total += step.wait; now = step.next; }
  assert.deepEqual(seen.map((s) => [s.typed, s.shown]), [[0, 0], [2, 0], [4, 0], [5, 0], [5, 1], [5, 2]]);
  assert.ok(total < 8000);
});
test('a block arrives with the line about it', () => {
  assert.deepEqual([...arrived([null, 'b1', 'b2'], 2)], ['b1']);
  assert.deepEqual([...arrived([null, 'b1', 'b2'], 3)], ['b1', 'b2']);
});
test('the made-up page adds up, so the check beside it is true', () => {
  const { assets, equity, liabilities, lines } = EXAMPLE_PAGE;
  assert.equal(assets, equity + liabilities);
  assert.deepEqual(checkIntegrity({ totalAssets: assets, totalLiabilities: liabilities, shareholdersEquity: equity } as StatementItems), []);
  const sum = (from: string) => lines.filter((l) => l.part === from).reduce((n, l) => n + l.value, 0);
  assert.deepEqual([sum('assets'), sum('equity'), sum('liabilities')], [assets, equity, liabilities]);
});
