import assert from 'node:assert/strict';
import { it } from 'node:test';
import { URL_SAFE_ALPHABET, generateTemporaryPassword } from '../../../scripts/lib/password.mjs';

it('a temporary password has 20 URL-safe characters and never repeats', () => {
  assert.equal(new Set(URL_SAFE_ALPHABET).size, 64);
  const made = Array.from({ length: 500 }, generateTemporaryPassword);
  for (const password of made) assert.match(password, /^[A-Za-z0-9_-]{20}$/);
  assert.equal(new Set(made).size, 500);
});
