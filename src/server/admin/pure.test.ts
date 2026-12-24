import assert from 'node:assert/strict';
import { it } from 'node:test';
import { maskEmail } from './mask.ts';

it('masks emails', () => {
  assert.equal(maskEmail('someone@example.com'), 'so***@e***.com');
  assert.equal(maskEmail('ab@x.co.example'), 'a***@x***.example');
  assert.equal(maskEmail('broken'), '***');
});
