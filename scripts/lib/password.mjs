// Temporary passwords for scripts/manage-user.mjs.
import crypto from 'node:crypto';

// RFC 4648 URL-safe alphabet: 64 symbols, so `byte & 63` is unbiased.
export const URL_SAFE_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** 20 URL-safe characters, 120 bits of entropy. */
export function generateTemporaryPassword() {
  return Array.from(crypto.randomBytes(20), (byte) => URL_SAFE_ALPHABET[byte & 63]).join('');
}
