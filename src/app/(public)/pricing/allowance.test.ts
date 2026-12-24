import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inPractice, squares, yearlySaving } from './allowance.ts';

test('a monthly number is said as a daily habit', () => {
  assert.equal(inPractice(0), 'None');
  assert.equal(inPractice(3), 'About 1 every 10 days');
  assert.equal(inPractice(15), 'About 1 every 2 days');
  assert.equal(inPractice(25), 'About 1 a day');
  assert.equal(inPractice(200), 'About 7 a day');
  assert.equal(inPractice(1000), 'About 33 a day');
});
test('squares stay within one grid', () => {
  assert.deepEqual(squares(2), { filled: 2, each: 1 });
  assert.deepEqual(squares(100), { filled: 100, each: 1 });
  assert.deepEqual(squares(250), { filled: 84, each: 3 });
});
test('a yearly price is compared with twelve months', () => {
  assert.equal(yearlySaving(11100, 111100), 22100);
  assert.equal(yearlySaving(undefined, 1200), 0);
  assert.equal(yearlySaving(100, 2000), 0);
});
