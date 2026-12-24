import assert from 'node:assert/strict';
import test from 'node:test';
import { waitText } from './wait-text.ts';

test('a wait is never said to be shorter than it is', () => {
  assert.deepEqual([0, 0.4, 9.2, 59, 60, 61, 900, 3599, 3600, 5000].map(waitText), ['1 second', '1 second', '10 seconds', '59 seconds', '1 minute', '2 minutes', '15 minutes', '60 minutes', '1 hour', '2 hours']);
});
