import assert from 'node:assert/strict';
import test from 'node:test';
import { entityTypeFromSic, sectorFromSic } from './sic.ts';

test('industry codes land in the sector people would expect', () => {
  const cases: [number, string | null, string][] = [
    [3021, 'Consumer goods', 'rubber footwear'], [3011, 'Automobiles', 'tyres'], [3080, 'Materials and mining', 'plastics'], [2834, 'Health care', 'medicines'], [2844, 'Consumer goods', 'cosmetics'], [2911, 'Energy', 'refining'],
    [2950, 'Materials and mining', 'asphalt'], [3571, 'Technology', 'computers'], [3674, 'Technology', 'chips'], [3640, 'Industrials', 'lighting'], [3711, 'Automobiles', 'cars'], [3721, 'Industrials', 'aircraft'], [3826, 'Health care', 'laboratory instruments'],
    [3841, 'Health care', 'surgical instruments'], [4512, 'Transport', 'airlines'], [4610, 'Energy', 'pipelines'], [4911, 'Utilities', 'electricity'], [4953, 'Services', 'waste'], [5331, 'Retail', 'variety stores'], [5812, 'Services', 'restaurants'],
    [6021, 'Financials', 'banks'], [6324, 'Health care', 'medical plans'], [6331, 'Financials', 'insurers'], [6798, 'Construction and property', 'REITs'], [7372, 'Technology', 'software'], [7990, 'Services', 'amusement'], [8880, null, 'depositary receipts'], [0, null, 'no code'],
  ];
  for (const [sic, sector, what] of cases) assert.equal(sectorFromSic(sic), sector, `${sic} ${what}`);
});
test('medical plans keep the insurer ratio rules', () => {
  assert.equal(entityTypeFromSic(6324), 'INSURER');
  assert.equal(entityTypeFromSic(6021), 'BANK');
  assert.equal(entityTypeFromSic(3021), 'GENERAL');
});
