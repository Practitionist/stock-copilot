import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { MetricPoint } from '../../contracts/company.ts';
import type { Entry } from './line-up.ts';
import { statedNotes } from './stated.ts';

const BASIS = 'As each bank states it, for the bank alone.';
const entry = (key: string, label: string, stated: boolean) => {
  const point = { key, value: 1, periodEnd: '2026-03-31', ...(stated ? { stated: { basis: BASIS } } : {}) } as unknown as MetricPoint;
  return { company: { id: 'a', short: 'Alpha Bank' }, series: { definition: { key, label }, latest: point, history: [point] } } as unknown as Pick<Entry, 'company' | 'series'>;
};

describe('what is said about ratios a bank states itself', () => {
  it('is said of all when all are stated', () => {
    assert.deepEqual(statedNotes([entry('roe', 'ROE', true), entry('nim', 'Net interest margin', true)]), [BASIS]);
  });
  it('names the ratios beside figures of the whole group', () => {
    assert.deepEqual(statedNotes([entry('revenue', 'Revenue', false), entry('roe', 'ROE', true), entry('gross_npa', 'Gross bad loans', true)]), ['ROE and Gross bad loans: as each bank states it, for the bank alone.']);
  });
});
