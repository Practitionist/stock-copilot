import assert from 'node:assert/strict';
import { it } from 'node:test';
import { PRIVATE_SECTOR_BANKS } from '../../small-list.ts';
import { measured } from '../../../boards/stated.ts';
import { BANK_REPORTS, statedFigures } from './figures.ts';

it('every figure is plausible, has a document and is of a bank on our list', () => {
  const most: Record<string, number> = { gross_npa: 10, net_npa: 5, nim: 10, casa: 80, capital_adequacy: 40, provision_coverage: 100, roa: 5, roe: 30, cost_of_funds: 12, credit_cost: 10 };
  for (const b of BANK_REPORTS.banks) {
    assert.ok(PRIVATE_SECTOR_BANKS.includes(b.id), b.id);
    for (const r of b.rows) {
      assert.ok(b.documents[r.doc], `${b.id} ${r.doc}`);
      for (const [year, v] of Object.entries(r.values)) assert.ok(/^20(?:2[1-6])$/.test(year) && Number(year) <= r.doc && v > (r.metric.startsWith('ro') ? -1 : 0) && v <= most[r.metric], `${b.id} ${r.metric} ${year} ${v}`);
    }
  }
});
it('has the provision coverage of all seven banks for the newest year', () => {
  assert.equal(statedFigures('NSE:ICICIBANK').find((f) => f.key === 'provision_coverage' && f.periodEnd === '2026-03-31')?.value, 75.8);
  for (const b of BANK_REPORTS.banks) for (const key of ['gross_npa', 'net_npa', 'nim', 'provision_coverage', 'capital_adequacy']) assert.ok(statedFigures(b.id).some((f) => f.key === key && f.periodEnd === '2026-03-31'), `${b.id} ${key}`);
});
it('the newer report wins, and a net ratio is below the gross one', () => {
  for (const { id } of BANK_REPORTS.banks) {
    const all = statedFigures(id), at = (key: string, end: string) => all.find((f) => f.key === key && f.periodEnd === end)?.value;
    assert.equal(new Set(all.map((f) => `${f.key} ${f.periodEnd}`)).size, all.length);
    for (const f of all.filter((x) => x.key === 'net_npa')) { const gross = at('gross_npa', f.periodEnd); if (gross !== undefined) assert.ok(f.value < gross, `${id} ${f.periodEnd}`); }
  }
  assert.match(statedFigures('NSE:HDFCBANK').find((f) => f.key === 'gross_npa' && f.periodEnd === '2025-03-31')!.source, /^Annual report 2025-26, HDFC Bank, page 400$/);
  assert.deepEqual(statedFigures('NSE:INFY'), []);
});

it('says on which page another margin of the same report stands', () => {
  const p = statedFigures('NSE:INDUSINDBK').find((f) => f.key === 'nim' && f.periodEnd === '2026-03-31')!;
  assert.deepEqual([p.also, p.alsoPage], [3.43, 172]);
  const note = measured([{ key: 'nim', label: 'Net interest margin', name: 'IndusInd Bank', points: [{ stated: { ...p } } as never] }]).join(' ');
  assert.match(note, /3\.43% \(page 172 of the same report\)/);
});
