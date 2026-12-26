import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { InstrumentRef, MetricPoint } from '../../../contracts/index.ts';
import type { AiDeps } from '../types.ts';
import { EvidenceLedger } from '../evidence/ledger.ts';
import { noSuchYear } from './asked-year.ts';

const bank = (id: string): InstrumentRef => ({ id: `NSE:${id}`, symbol: id, exchange: 'NSE', name: `${id} Bank Limited`, country: 'IN', sector: null, currency: 'INR', entityType: 'BANK', coverage: true } as unknown as InstrumentRef);
const deps = { market: { getMetrics: async (id: string, keys: string[]) => keys.flatMap((key) => [2021, 2022, 2026].map((y): MetricPoint => ({ key, periodType: 'ANNUAL', periodEnd: `${y}-03-31`, value: (id === 'NSE:Alpha' ? 1 : 2) + (y - 2021) / 10, currency: null, status: 'OK', reason: null, formulaVersion: 't@1', provenance: null } as unknown as MetricPoint))) } } as unknown as AiDeps;
const two = [bank('Alpha'), bank('Beta')], ask = async (q: string, companies = two) => { const ledger = new EvidenceLedger(); const r = await noSuchYear(q, companies, ledger, deps); return r && { ...r, ledger }; };

describe('a year we do not have', () => {
  it('is said first, with the years we have, and the nearest is named as such', async () => {
    const r = (await ask('Show me the gross NPA of Alpha Bank and Beta Bank in FY2016.'))!;
    assert.match(r.text, /^We do not have gross NPA for Alpha Bank and Beta Bank for 2016\. Our figures run from 2021 to 2026\. The nearest year is 2021: Alpha Bank’s gross NPA was 1% in the year to 31 March 2021\. Beta Bank’s gross NPA was 2% in the year to 31 March 2021\.$/);
    assert.equal(r.citationIds.length, 2);
    assert.match((await ask('Gross NPA and net NPA of Alpha Bank in FY2015 and FY2018'))!.text, /for 2015 or 2018\..*The nearest year is 2021/);
    assert.match((await ask('Net NPA of Alpha Bank in 2031'))!.text, /The nearest year is 2026/);
  });
  it('is not every question', async () => {
    for (const q of ['Gross NPA of Alpha Bank in 2022', 'Gross NPA of Alpha Bank', 'Alpha Bank in the quarter to June 2016: net NPA', 'What happened at Alpha Bank in 2016?']) assert.equal(await ask(q), null, q);
  });
});

describe('a year we have for one measure and not for another', () => {
  it('is said for the one that lacks it', async () => {
    const mixed = { market: { getMetrics: async (id: string, keys: string[]) => (await deps.market.getMetrics(id, keys)).filter((p) => p.key !== 'nim' || !p.periodEnd.startsWith('2022')) } } as unknown as AiDeps;
    const r = await noSuchYear('Rank the banks by net NPA and NIM in 2022', two, new EvidenceLedger(), mixed);
    assert.equal(r!.text, 'We do not have net interest margin for Alpha Bank and Beta Bank for 2022. Our figures run from 2021 to 2026.'); assert.deepEqual([r!.keys, r!.citationIds], [['nim'], []]);
  });
});
