import assert from 'node:assert/strict';
import { test } from 'node:test';
import { diffLines } from './diff.ts';

test('the diff marks what changed and keeps what did not', () => {
  assert.deepEqual(diffLines('a\nb\nc', 'a\nc\nd').map((l) => `${l.kind}:${l.text}`), ['same:a', 'removed:b', 'same:c', 'added:d']);
  assert.deepEqual(diffLines('', 'x').map((l) => l.kind), ['added']);
});
