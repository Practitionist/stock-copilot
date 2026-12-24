import assert from 'node:assert/strict';
import test from 'node:test';
import { checkIntegrity } from '../../server/finance/integrity.ts';
import type { StatementItems } from '../../contracts/metrics.ts';
import { EXAMPLE_PAGE } from './example-page.ts';
import { QUESTION_MAX } from './questions.ts';
import { tidyQuestion } from './waiting-question.ts';
import { arrived, nextStep, START, type Playing } from './replay-steps.ts';

test('a typed question is kept as it is, and always fits in a cookie', () => {
  const asked = 'How did R&D + debt change at Dr. Reddy’s? 50% #1 "x"';
  assert.equal(tidyQuestion(`  ${asked}\n `), asked);
  assert.deepEqual([tidyQuestion('  '), tidyQuestion(null), tidyQuestion(undefined)], [null, null, null]);
  for (const letter of ['a', 'क', '😀', '\ud800']) assert.ok(encodeURIComponent(tidyQuestion(letter.repeat(6000))!).length <= 3600, letter);
  assert.equal(tidyQuestion('क'.repeat(QUESTION_MAX)), 'क'.repeat(QUESTION_MAX), 'the box takes no more than fits');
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
