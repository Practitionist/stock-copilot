import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { it } from 'node:test';

const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).map((f) => f.replaceAll('\\', '/')).filter((f) => /\.tsx?$/.test(f) && !f.startsWith('generated') && !/\.test\.tsx?$/.test(f));
const using = (pattern: RegExp) => files.filter((f) => pattern.test(readFileSync(`src/${f}`, 'utf8'))).sort();

/** Loading a whole company reads the better part of a megabyte, and the free database sends 5 GB a month. */
it('whole companies are read from the database only by what keeps them', () => {
  assert.deepEqual(using(/\bmarketService\.(?:getCompany|getRedFlags)\b/), ['app/dev/ui/charts/page.tsx']);
  assert.deepEqual(using(/\bload(?:Facts|Company)\(/), ['server/market/company.ts', 'server/market/kept.ts']);
});
it('what keeps them has no way to know who is asking', () => {
  assert.doesNotMatch(readFileSync('src/server/market/kept.ts', 'utf8'), /viewerId|userId|server\/(?:reports|auth|privacy)/);
});
it('an answer written by AI takes everything about a company from one reading', () => {
  assert.match(readFileSync('src/server/ai/index.ts', 'utf8'), /oneReading\(\)/);
});
