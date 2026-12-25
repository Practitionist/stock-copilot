import assert from 'node:assert/strict';
import { it } from 'node:test';
import { missingName } from './types.ts';

it('says what is missing in plain words', () => {
  assert.deepEqual(['netNpaAmount', 'prior.longTermDebt', 'sharesOutstanding', 'totalCapital', 'inventory', 'quarterly statement ending 2024-08-10'].map(missingName),
    ['net bad loans', 'long-term debt a year earlier', 'share count', 'total capital', 'inventory', 'quarterly statement ending 2024-08-10']);
});
