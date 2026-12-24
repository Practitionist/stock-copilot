import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { type LineItem, LINE_ITEMS, METRIC_KEYS, METRICS, type StatementItems } from '../../contracts/metrics.ts';
import type { FinanceInput } from '../../contracts/services.ts';
import { computeMetrics } from './compute.ts';
import { DERIVATIONS } from './metrics/calc.ts';
import { SHAREHOLDING_FORMULAS, STATEMENT_FORMULAS } from './metrics/registry.ts';
import { find, FY2024, FY2025, GENERAL, input, lender, period, quarter, scaled } from './testing/fixtures.ts';

const near = (actual: number | null, expected: number, eps = 1e-6) =>
  assert.ok(actual !== null && Math.abs(actual - expected) <= eps, `expected ${actual} to be within ${eps} of ${expected}`);
const last = (over: StatementItems, prior: StatementItems = {}) =>
  computeMetrics({ ...GENERAL, annual: [period('2024-03-31', { ...FY2024, ...prior }), period('2025-03-31', { ...FY2025, ...over })] });

describe('registry', () => {
  it('has exactly one formula for every key in METRICS, and none besides', () => {
    const keys = [...STATEMENT_FORMULAS.keys(), ...SHAREHOLDING_FORMULAS.keys()];
    assert.deepEqual([...keys].sort(), [...METRIC_KEYS].sort());
    assert.equal(new Set(keys).size, keys.length);
  });
  it('is documented key by key, with the same version, in README.md', () => {
    const readme = readFileSync(new URL('./README.md', import.meta.url), 'utf8');
    for (const [key, f] of [...STATEMENT_FORMULAS, ...SHAREHOLDING_FORMULAS]) {
      const row = readme.split('\n').find((l) => l.startsWith(`| \`${key}\``));
      assert.ok(row?.includes(`\`${f.version}\``), `README row for ${key} with ${f.version}`);
    }
  });
});

describe('worked examples: general company, FY2025', () => {
  const rows = computeMetrics(GENERAL);
  // [key, expected, hand calculation]
  const cases: [string, number, string][] = [
    ['revenue', 1200, 'reported'],
    ['net_income', 186, 'reported'],
    ['revenue_growth_yoy', 20, '(1200 - 1000) / 1000'],
    ['profit_growth_yoy', 24, '(186 - 150) / 150'],
    ['revenue_cagr_3y', 25.992105, '(1200 / 600)^(1/3) - 1 = 1.25992105 - 1'],
    ['revenue_cagr_5y', 19.135790, '(1200 / 500)^(1/5) - 1 = 1.1913579 - 1'],
    ['profit_cagr_3y', 25.992105, '(186 / 93)^(1/3) - 1'],
    ['gross_margin', 41.666667, '(1200 - 700) / 1200'],
    ['operating_margin', 25.833333, '310 / 1200'],
    ['net_margin', 15.5, '186 / 1200'],
    ['roce', 35.227273, '310 / mean(1200 - 240, 1000 - 200) = 310 / 880'],
    ['roe', 33.214286, '186 / mean(620, 500) = 186 / 560'],
    ['roic', 30.592105, '310 x (1 - 62/248) / mean(270+620-70, 250+500-50) = 232.5 / 760'],
    ['roa', 16.909091, '186 / mean(1200, 1000) = 186 / 1100'],
    ['ocf', 222, 'reported'],
    ['fcf', 150, '222 - 72'],
    ['ocf_to_ebitda', 60, '222 / (310 + 60)'],
    ['ocf_to_net_income', 1.193548, '222 / 186'],
    ['receivable_days', 36.5, '365 x mean(140, 100) / 1200'],
    ['inventory_days', 73, '365 x mean(160, 120) / 700'],
    ['debt_to_equity', 0.435484, '270 / 620'],
    ['interest_cover', 5, '310 / 62'],
    ['current_ratio', 2, '480 / 240'],
    ['market_cap', 3000, '30 x 100'],
    ['pe', 16.129032, '3000 / 186'],
    ['pb', 4.838710, '3000 / 620'],
    ['fcf_yield', 5, '150 / 3000'],
    // DSRI 7/6, GMI 0.96, AQI 4/3, SGI 1.2, DEPI 31/33, SGAI 13/12, TATA -0.03, LVGI 23/24:
    // -4.84 + 1.073333 + 0.50688 + 0.538667 + 1.0704 + 0.108030 - 0.186333 - 0.14037 - 0.313375
    ['beneish_m', -2.182768, 'sum above'],
    // Fails only "current ratio improved" (2.0 in both years).
    ['piotroski_f', 8, '9 - 1'],
    // X1 0.2, X2 0.35, X3 0.258333, X4 1.068966: 1.312 + 1.141 + 1.736 + 1.122414
    ['altman_z', 5.311414, 'sum above'],
    ['accruals_ratio', -3.272727, '(186 - 222) / 1100'],
    ['promoter_holding', 51.2, 'reported'],
    ['promoter_pledge', 4, 'reported'],
  ];
  for (const [key, expected, hand] of cases) {
    it(`${key} = ${expected} (${hand})`, () => {
      const row = find(rows, key);
      assert.equal(row.status, 'OK', row.missing.join());
      near(row.value, expected);
      assert.deepEqual(row.missing, []);
    });
  }
  it('implied_fcf_growth reproduces the market value when put back into a hand-written DCF', () => {
    const row = find(rows, 'implied_fcf_growth');
    assert.ok(row.value !== null);
    const g = row.value / 100;
    let [pv, cash] = [0, 150]; // free cash flow 222 - 72
    for (let t = 1; t <= 10; t += 1) { cash *= 1 + g; pv += cash / 1.12 ** t; }
    pv += (cash * 1.05) / (0.12 - 0.05) / 1.12 ** 10;
    near(pv, 3000, 1e-4);
    assert.match(row.formulaVersion, /r=12%,g=5%,10y/);
  });
  it('covers every non-lender key above, so no formula ships without an example', () => {
    const tested = new Set([...cases.map(([k]) => k), 'implied_fcf_growth']);
    assert.deepEqual(METRICS.filter((m) => m.group !== 'lender' && !tested.has(m.key)).map((m) => m.key), []);
  });
  it('records which statements and items were used', () => {
    assert.deepEqual(find(rows, 'roe').inputs, { statementIds: ['C-A-2025-03-31', 'C-A-2024-03-31'], items: ['netIncome', 'shareholdersEquity'] });
    assert.deepEqual(find(rows, 'gross_margin').inputs.items, ['revenue', 'costOfRevenue']);
  });
});

describe('worked examples: bank, FY2025', () => {
  const rows = computeMetrics(lender('BANK'));
  const cases: [string, number, string][] = [
    ['nim', 3.8, '380 / 10000'],
    ['gross_npa', 2.5, '200 / 8000'],
    ['net_npa', 0.636943, '50 / 7850'],
    ['provision_coverage', 75, '(200 - 50) / 200'],
    ['capital_adequacy', 17, '1190 / 7000'],
    ['casa', 42, '3780 / 9000'],
    ['cost_of_funds', 6, '570 / mean(9000 + 1000, 8000 + 1000) = 570 / 9500'],
    ['credit_cost', 1, '75 / mean(8000, 7000) = 75 / 7500'],
    ['roe', 12.631579, '120 / mean(1000, 900)'],
    ['roa', 1.116279, '120 / mean(11500, 10000)'],
  ];
  for (const [key, expected, hand] of cases) it(`${key} = ${expected} (${hand})`, () => near(find(rows, key).value, expected));
  it('has an example for every lender key', () => {
    assert.deepEqual(METRICS.filter((m) => m.group === 'lender' && !cases.some(([k]) => k === m.key)), []);
  });
});

describe('which business a metric applies to', () => {
  const generalOnly = ['beneish_m', 'altman_z', 'piotroski_f', 'roce', 'debt_to_equity', 'ocf_to_ebitda', 'ocf_to_net_income'];
  for (const entity of ['BANK', 'NBFC', 'INSURER'] as const) {
    it(`refuses general-company metrics for ${entity}, even when the inputs are there`, () => {
      const rows = computeMetrics({ ...GENERAL, entityType: entity });
      for (const key of generalOnly) {
        const row = find(rows, key);
        assert.deepEqual([row.status, row.value, row.missing], ['NOT_APPLICABLE', null, []], key);
      }
    });
  }
  it('refuses lender metrics for a general company and CASA for an NBFC', () => {
    assert.equal(find(computeMetrics(GENERAL), 'nim').status, 'NOT_APPLICABLE');
    assert.equal(find(computeMetrics(lender('NBFC')), 'casa').status, 'NOT_APPLICABLE');
  });
  it('lets an NBFC without deposits have a cost of funds, but not a bank', () => {
    const drop = (source: FinanceInput): FinanceInput => ({ ...source, annual: source.annual.map((p) => ({ ...p, items: { ...p.items, deposits: null } })) });
    near(find(computeMetrics(drop(lender('NBFC'))), 'cost_of_funds').value, 57); // 570 / 1000
    assert.deepEqual(find(computeMetrics(drop(lender('BANK'))), 'cost_of_funds').missing, ['deposits', 'prior.deposits']);
  });
  it('does not mix an NBFC year with deposits and one without', () => {
    const s = lender('NBFC');
    s.annual[0] = { ...s.annual[0], items: { ...s.annual[0].items, deposits: null } };
    assert.deepEqual(find(computeMetrics(s), 'cost_of_funds').missing, ['prior.deposits']);
  });
});

describe('missing and unusable inputs', () => {
  it('lists each required item when it is absent, for every formula', () => {
    let checked = 0;
    for (const [key, f] of STATEMENT_FORMULAS) {
      const base = METRICS.find((m) => m.key === key)?.group === 'lender' ? lender('BANK') : GENERAL;
      for (const item of f.requires) {
        // Remove what the item could be derived from as well.
        const gone = new Set<LineItem>([item, ...(DERIVATIONS[item]?.from ?? [])]);
        const cut = { ...base, annual: base.annual.map((p) => ({ ...p, items: Object.fromEntries(Object.entries(p.items).filter(([k]) => !gone.has(k as LineItem))) })) };
        const row = find(computeMetrics(cut), key);
        assert.equal(row.status, 'INSUFFICIENT_DATA', `${key} without ${item}`);
        assert.equal(row.value, null);
        assert.ok(row.missing.includes(item), `${key} should list ${item}, got ${row.missing}`);
        checked += 1;
      }
    }
    assert.ok(checked > 80, `${checked} pairs`);
  });
  it('treats NaN and Infinity as missing', () => {
    for (const bad of [NaN, Infinity, -Infinity]) assert.deepEqual(find(last({ netIncome: bad }), 'net_margin').missing, ['netIncome']);
  });
  it('reports zero and negative equity instead of a misleading ratio', () => {
    for (const shareholdersEquity of [0, -50]) {
      const rows = last({ shareholdersEquity });
      for (const key of ['roe', 'debt_to_equity', 'pb']) assert.deepEqual([find(rows, key).status, find(rows, key).missing], ['INSUFFICIENT_DATA', ['shareholdersEquity above zero']], key);
    }
    assert.deepEqual(find(last({}, { shareholdersEquity: -100 }), 'roe').missing, ['prior.shareholdersEquity above zero']);
  });
  it('handles a loss: margins go negative, P/E and cash vs profit are undefined', () => {
    const rows = last({ netIncome: -60 });
    near(find(rows, 'net_margin').value, -5); // -60 / 1200
    near(find(rows, 'profit_growth_yoy').value, -140); // (-60 - 150) / 150
    for (const key of ['pe', 'ocf_to_net_income']) assert.deepEqual(find(rows, key).missing, ['netIncome above zero']);
  });
  it('refuses growth from a loss or from zero', () => {
    for (const netIncome of [0, -10]) assert.deepEqual(find(last({}, { netIncome }), 'profit_growth_yoy').missing, ['prior.netIncome above zero']);
    const annual = GENERAL.annual.map((p) => (p.periodEnd === '2022-03-31' ? { ...p, items: { ...p.items, netIncome: -5 } } : p));
    assert.deepEqual(find(computeMetrics({ ...GENERAL, annual }), 'profit_cagr_3y').missing, ['3y-ago.netIncome above zero']);
  });
  it('refuses a yearly growth rate that ends in a loss', () => {
    const annual = GENERAL.annual.map((p) => (p.periodEnd === '2025-03-31' ? { ...p, items: { ...p.items, netIncome: -5 } } : p));
    assert.deepEqual(find(computeMetrics({ ...GENERAL, annual }), 'profit_cagr_3y').missing, ['netIncome not negative']);
  });
  it('handles zero revenue', () => {
    const rows = last({ revenue: 0 });
    for (const key of ['gross_margin', 'net_margin', 'receivable_days']) assert.deepEqual(find(rows, key).missing, ['revenue above zero'], key);
    near(find(rows, 'revenue_growth_yoy').value, -100);
  });
  it('does not call zero interest an infinite cover', () => assert.deepEqual(find(last({ interestExpense: 0 }), 'interest_cover').missing, ['interestExpense above zero']));
  it('refuses a tax rate outside 0 to 100%', () => assert.deepEqual(find(last({ taxExpense: -10 }), 'roic').missing, ['effective tax rate between 0% and 100%']));
  it('treats capital expenditure as money spent whichever sign the source uses', () => near(find(last({ capex: -72 }), 'fcf').value, 150));
  it('uses securities in the M-Score only when both years report them', () => {
    near(find(last({ securities: 20 }), 'beneish_m').value, -2.182768);
    // AQI becomes (1 - 1060/1200) / (1 - 920/1000) = 0.116667 / 0.08 = 1.458333, so +0.404 x 0.125 = +0.0505
    near(find(last({ securities: 20 }, { securities: 20 }), 'beneish_m').value, -2.182768 + 0.0505);
  });
  it('rejects a pledge above 100%', () => {
    const rows = computeMetrics({ ...GENERAL, shareholding: [{ periodEnd: '2025-03-31', promoterPct: 50, promoterPledgedPct: 140 }] });
    assert.deepEqual(find(rows, 'promoter_pledge').missing, ['promoterPledgedPct between 0 and 100']);
  });
});

describe('price', () => {
  it('values only the newest period, because only the latest close is known', () => {
    const rows = computeMetrics(GENERAL);
    assert.deepEqual(find(rows, 'pe', '2024-03-31').missing, ['price at this period end']);
  });
  it('says so when there is no price or the price is from another time', () => {
    assert.deepEqual(find(computeMetrics({ ...GENERAL, price: null }), 'pe').missing, ['price']);
    for (const date of ['2024-12-31', '2027-01-31', 'not a date']) {
      assert.deepEqual(find(computeMetrics({ ...GENERAL, price: { close: 30, date } }), 'market_cap').missing, ['price and statement close enough in date']);
    }
  });
  it('keeps market value exact to the paisa', () => {
    // 0.1 x 3 is 0.30000000000000004 in binary floating point.
    const rows = computeMetrics({ ...GENERAL, annual: [period('2025-03-31', { sharesOutstanding: 3 })], price: { close: 0.1, date: '2025-04-01' } });
    assert.equal(find(rows, 'market_cap').value, 0.3);
  });
  it('gives no implied growth for a currency without a stated discount rate', () => {
    const annual = GENERAL.annual.map((p) => ({ ...p, currency: 'EUR' }));
    assert.deepEqual(find(computeMetrics({ ...GENERAL, annual }), 'implied_fcf_growth').missing, ['discount rate for EUR']);
  });
});

describe('properties', () => {
  // Small seeded generator (mulberry32), so a failure can be repeated.
  const random = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
  it('multiplying all amounts by k leaves every ratio, score and day count unchanged', () => {
    for (const source of [GENERAL, lender('BANK')]) {
      const before = computeMetrics(source);
      for (const k of [0.001, 7, 1e7]) {
        const after = computeMetrics(scaled(source, k));
        before.forEach((row, i) => {
          assert.equal(after[i].status, row.status, `${row.key} x${k}`);
          if (row.value === null || after[i].value === null) return;
          const money = METRICS.find((m) => m.key === row.key)?.unit === 'currency';
          const expected = money ? row.value * k : row.value;
          near(after[i].value, expected, Math.max(1e-6, Math.abs(expected) * 1e-8) + (money ? 0.005 : 0));
        });
      }
    }
  });
  it('never lets NaN or Infinity out, and always pairs a null with a reason', () => {
    const next = random(42);
    const odd = [0, -1, 1, null, NaN, Infinity, 1e-300, 1e300, -1e300, Number.MIN_VALUE, Number.MAX_VALUE];
    const items = (): StatementItems => Object.fromEntries(LINE_ITEMS.map((i) => [i, next() < 0.4 ? odd[Math.floor(next() * odd.length)] : (next() - 0.2) * 1000]));
    for (let n = 0; n < 150; n += 1) {
      const entityType = (['GENERAL', 'BANK', 'NBFC', 'INSURER'] as const)[n % 4];
      const rows = computeMetrics(input({
        entityType, annual: ['2022', '2023', '2024', '2025'].map((y) => period(`${y}-03-31`, items())),
        quarterly: ['2024-06-30', '2024-09-30', '2024-12-31', '2025-03-31'].map((d) => quarter(d, items())), price: { close: next() * 100, date: '2025-04-01' },
      }));
      assert.equal(rows.length, 8 * METRICS.length);
      for (const r of rows) {
        if (r.status === 'OK') assert.ok(Number.isFinite(r.value) && r.missing.length === 0, `${r.key} ${r.value}`);
        else assert.ok(r.value === null && (r.status === 'NOT_APPLICABLE' ? r.missing.length === 0 : r.missing.length > 0), r.key);
      }
    }
  });
  it('gives the same answer twice, does not change its input, and ignores the order of periods', () => {
    const copy = structuredClone(GENERAL);
    const first = computeMetrics(GENERAL);
    assert.deepEqual(GENERAL, copy);
    assert.deepEqual(computeMetrics({ ...GENERAL, annual: [...GENERAL.annual].reverse() }), first);
  });
});
