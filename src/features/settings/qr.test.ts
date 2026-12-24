import assert from 'node:assert/strict';
import { test } from 'node:test';
import { qrMatrix } from './qr.ts';

test('picks the smallest version that fits and keeps the finder patterns', () => {
  assert.equal(qrMatrix('hello').length, 21);
  const long = qrMatrix('otpauth://totp/Stock%20Copilot:someone@example.com?secret=ABCDEFGHIJKLMNOPQRSTUVWXYZ234567&issuer=Stock%20Copilot');
  assert.ok(long.length > 21 && (long.length - 17) % 4 === 0);
  // Top-left finder: dark ring, light ring, dark centre.
  assert.deepEqual([long[0][0], long[1][1], long[3][3], long[7][7]], [true, false, true, false]);
});

test('refuses text that is too long rather than drawing a wrong code', () => {
  assert.throws(() => qrMatrix('x'.repeat(2000)), /too long/i);
});
