import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { companyFactsSchema, normaliseCompanyFacts, type CompanyFacts } from './normalise.ts';

type RawFact = CompanyFacts['facts'][string][string]['units'][string][number];
const q1 = { accn: 'Q1', fy: 2025, fp: 'Q1', form: '10-Q', filed: '2025-05-01' };
const q2 = { accn: 'Q2', fy: 2025, fp: 'Q2', form: '10-Q', filed: '2025-08-01' };
const q3 = { accn: 'Q3', fy: 2025, fp: 'Q3', form: '10-Q', filed: '2025-11-01' };
const fy = { accn: 'FY', fy: 2025, fp: 'FY', form: '10-K', filed: '2026-02-15' };
const flow = (start: string, end: string, val: number, filing: Partial<RawFact>): RawFact => ({ start, end, val, ...filing }) as RawFact;
const stock = (end: string, val: number, filing: Partial<RawFact>): RawFact => ({ end, val, ...filing }) as RawFact;
const S = '2025-01-01', E1 = '2025-03-31', E2 = '2025-06-30', E3 = '2025-09-30', E4 = '2025-12-31';

function company(extra: Record<string, RawFact[]> = {}, shares: RawFact[] = []): CompanyFacts {
  const usd: Record<string, RawFact[]> = {
    Assets: [stock(E1, 100, q1), stock(E2, 110, q2), stock(E3, 120, q3), stock(E4, 130, fy)],
    Revenues: [flow(S, E1, 10, q1), flow('2025-04-01', E2, 12, q2), flow(S, E2, 22, q2), flow('2025-07-01', E3, 13, q3), flow(S, E3, 35, q3), flow(S, E4, 50, fy)],
    NetIncomeLoss: [flow(S, E1, 1, q1), flow('2025-04-01', E2, 2, q2), flow(S, E2, 3, q2), flow('2025-07-01', E3, 3, q3), flow(S, E3, 6, q3), flow(S, E4, 10, fy)],
    NetCashProvidedByUsedInOperatingActivities: [flow(S, E1, 2, q1), flow(S, E2, 5, q2), flow(S, E3, 9, q3), flow(S, E4, 14, fy)],
    ...extra,
  };
  return companyFactsSchema.parse({ cik: 1, entityName: 'Test', facts: {
    'us-gaap': { ...Object.fromEntries(Object.entries(usd).map(([tag, facts]) => [tag, { units: { USD: facts } }])), EarningsPerShareDiluted: { units: { 'USD/shares': [flow(S, E3, 0.6, q3), flow(S, E4, 1, fy)] } } },
    dei: { EntityCommonStockSharesOutstanding: { units: { shares: shares } } },
  } });
}
const quarter = (input: CompanyFacts, end: string) => normaliseCompanyFacts(input, { lender: false }).filter((s) => s.periodType === 'QUARTER' && s.periodEnd === end);

describe('SEC facts to statements', () => {
  it('keeps year-to-date figures out of quarters and separates cash flow by subtraction', () => {
    const [second] = quarter(company(), E2);
    assert.equal(second.items.revenue, 12);
    assert.equal(second.items.operatingCashFlow, 3);
    assert.equal(second.items.totalAssets, 110);
    assert.match(second.derivation ?? '', /year to date/);
    assert.equal(quarter(company(), E1)[0].derivation, null);
  });

  it('derives the fourth quarter as the year minus nine months, and never derives EPS', () => {
    const [fourth] = quarter(company(), E4);
    assert.deepEqual([fourth.items.revenue, fourth.items.netIncome, fourth.items.operatingCashFlow, fourth.items.totalAssets], [15, 4, 5, 130]);
    assert.equal(fourth.items.eps, undefined);
    assert.equal(fourth.fiscalLabel, 'Q4 FY2025');
    assert.match(fourth.derivation ?? '', /full year minus nine months/);
  });

  it('does not derive a quarter from two different tags', () => {
    const input = company({ InterestExpense: [flow(S, E3, 6, q3)], InterestExpenseNonoperating: [flow(S, E4, 9, fy)] });
    assert.equal(quarter(input, E4)[0].items.interestExpense, undefined);
  });

  it('has no fourth quarter when the nine-month filing is missing', () => {
    const input = company();
    for (const tag of Object.values(input.facts['us-gaap'])) for (const unit of Object.keys(tag.units)) tag.units[unit] = tag.units[unit].filter((f) => f.accn !== 'Q3');
    assert.equal(quarter(input, E4).length, 0);
  });

  it('leaves total debt empty when the current part is not reported', () => {
    const noCurrent = company({ LongTermDebtNoncurrent: [stock(E4, 40, fy)] });
    const both = company({ LongTermDebtNoncurrent: [stock(E4, 40, fy)], LongTermDebtCurrent: [stock(E4, 5, fy)], CommercialPaper: [stock(E4, 2, fy)], ShortTermBorrowings: [stock(E4, 3, fy)] });
    const annual = (c: CompanyFacts) => normaliseCompanyFacts(c, { lender: false }).find((s) => s.periodType === 'ANNUAL')!;
    assert.equal(annual(noCurrent).items.totalDebt, undefined);
    assert.equal(annual(noCurrent).items.longTermDebt, 40);
    assert.equal(annual(both).items.totalDebt, 48, 'commercial paper is inside short-term borrowings and must not be added twice');
  });

  it('uses the cover-page share count only for the filing’s own period', () => {
    const input = company({}, [stock('2026-01-31', 1000, fy)]);
    assert.equal(normaliseCompanyFacts(input, { lender: false }).find((s) => s.periodType === 'ANNUAL')?.items.sharesOutstanding, 1000);
    assert.equal(quarter(input, E3)[0].items.sharesOutstanding, undefined);
  });

  it('drops a gross loan figure that is smaller than the net one', () => {
    const input = company({ FinancingReceivableExcludingAccruedInterestBeforeAllowanceForCreditLoss: [stock(E4, 90, fy)], FinancingReceivableExcludingAccruedInterestAfterAllowanceForCreditLoss: [stock(E4, 95, fy)] });
    const items = normaliseCompanyFacts(input, { lender: true }).find((s) => s.periodType === 'ANNUAL')!.items;
    assert.deepEqual([items.grossAdvances, items.netAdvances], [undefined, 95]);
  });
});

describe('one definition per series', () => {
  const filing = (year: number) => ({ accn: `K${year}`, fy: year, fp: 'FY', form: '10-K', filed: `${year + 1}-02-15` });
  type Column = Record<string, number>;
  /** Each filing gives columns of tag values: its own year, and optionally the year before. */
  const build = (filings: Record<number, { own: Column; prior?: Column }>): CompanyFacts => {
    const tags: Record<string, { units: { USD: RawFact[] } }> = { Assets: { units: { USD: [] } } };
    for (const [y, { own, prior }] of Object.entries(filings)) for (const [year, column] of [[Number(y), { NetIncomeLoss: 5, ...own }], ...(prior ? [[Number(y) - 1, { NetIncomeLoss: 5, ...prior }] as const] : [])] as [number, Column][]) {
      tags.Assets.units.USD.push(stock(`${year}-12-31`, 500, filing(Number(y))));
      for (const [tag, val] of Object.entries(column)) (tags[tag] ??= { units: { USD: [] } }).units.USD.push(tag.startsWith('LongTermDebt') || tag === 'CommercialPaper' ? stock(`${year}-12-31`, val, filing(Number(y))) : flow(`${year}-01-01`, `${year}-12-31`, val, filing(Number(y))));
    }
    return companyFactsSchema.parse({ cik: 1, entityName: 'T', facts: { 'us-gaap': tags } });
  };
  const RFC = 'RevenueFromContractWithCustomerExcludingAssessedTax';
  const annual = (c: CompanyFacts, year: number) => normaliseCompanyFacts(c, { lender: false }).filter((s) => s.periodType === 'ANNUAL' && s.periodEnd === `${year}-12-31`);

  it('compares like with like when a company stops reporting total revenue (was -23%, is +10%)', () => {
    const c = build({ 2023: { own: { Revenues: 143, [RFC]: 100 } }, 2024: { own: { [RFC]: 110 } } });
    assert.deepEqual([annual(c, 2023).at(-1)!.items.revenue, annual(c, 2024).at(-1)!.items.revenue], [100, 110]);
    assert.deepEqual(annual(c, 2024)[0].definitionBreaks, []);
  });
  it('takes the prior-year column of the newer filing when the old filing lacks the tag', () => {
    const versions = annual(build({ 2023: { own: { Revenues: 143 } }, 2024: { own: { [RFC]: 110 }, prior: { [RFC]: 100 } } }), 2023);
    assert.deepEqual(versions.map((v) => [v.items.revenue, v.redefined, v.accession]), [[143, [], 'K2023'], [100, ['revenue'], 'K2024']]);
  });
  it('marks a break, and keeps both values, when no filing gives a common tag', () => {
    const c = build({ 2022: { own: { Revenues: 130 } }, 2023: { own: { Revenues: 143 } }, 2024: { own: { [RFC]: 110 } }, 2025: { own: { [RFC]: 121 } } });
    assert.deepEqual([2022, 2023, 2024, 2025].map((y) => [annual(c, y)[0].items.revenue, annual(c, y)[0].definitionBreaks]), [[130, []], [143, []], [110, ['revenue']], [121, []]]);
  });
  it('sees a mere renaming, where both tags always carry the same value, as one series', () => {
    const c = build({ 2022: { own: { Revenues: 90 } }, 2023: { own: { Revenues: 100 } }, 2024: { own: { [RFC]: 110 }, prior: { [RFC]: 100 } } });
    assert.ok([2022, 2023, 2024].every((y) => annual(c, y).length === 1 && annual(c, y)[0].definitionBreaks.length === 0));
    // One equal year does not make up for one that differs.
    const mixed = build({ 2021: { own: { Revenues: 80 } }, 2022: { own: { Revenues: 90, [RFC]: 70 } }, 2023: { own: { Revenues: 100, [RFC]: 100 } }, 2024: { own: { [RFC]: 110 } } });
    assert.deepEqual([annual(mixed, 2022)[0].items.revenue, annual(mixed, 2022)[0].definitionBreaks], [70, ['revenue']]);
  });
  it('applies to profit, capital spending and debt as well', () => {
    const profit = build({ 2023: { own: { ProfitLoss: 9 }, prior: {} }, 2024: { own: { PaymentsToAcquireProductiveAssets: 30 } }, 2022: { own: { PaymentsToAcquirePropertyPlantAndEquipment: 10 } } });
    assert.deepEqual(annual(profit, 2024)[0].definitionBreaks, ['capex']);
    const debt = build({ 2023: { own: { LongTermDebtNoncurrent: 40, LongTermDebtCurrent: 5 } }, 2024: { own: { LongTermDebt: 60 } } });
    assert.deepEqual(annual(debt, 2024)[0].definitionBreaks, ['totalDebt']);
  });
  it('gives no total debt once a part of it has moved to a tag we do not read', () => {
    const own = { LongTermDebtNoncurrent: 40, LongTermDebtCurrent: 5 };
    const moved = build({ 2023: { own: { ...own, CommercialPaper: 20 } }, 2024: { own, prior: own } });
    assert.deepEqual([annual(moved, 2023).at(-1)!.items.totalDebt, annual(moved, 2024)[0].items.totalDebt], [65, undefined]);
    const repaid = build({ 2023: { own: { ...own, CommercialPaper: 20 } }, 2024: { own, prior: { ...own, CommercialPaper: 20 } } });
    assert.deepEqual([annual(repaid, 2023).at(-1)!.items.totalDebt, annual(repaid, 2024)[0].items.totalDebt], [65, 45]);
  });
  it('prefers a cash flow figure worked out under the usual tag to a one-off tag in one quarter', () => {
    const usual = { PaymentsToAcquirePropertyPlantAndEquipment: [flow(S, E1, 9, q1), flow(S, E2, 20, q2), flow(S, E3, 32, q3), flow(S, E4, 43, fy)] };
    const c = company({ ...usual, PaymentsToAcquireProductiveAssets: [flow('2025-07-01', E3, 38, q3)] });
    assert.deepEqual([E1, E2, E3, E4].map((e) => quarter(c, e)[0].items.capex), [9, 11, 12, 11]);
    assert.ok([E1, E2, E3, E4].every((e) => quarter(c, e)[0].definitionBreaks.length === 0));
  });
});

describe('Microsoft’s real filings, 2015 to 2018', () => {
  const real = companyFactsSchema.parse(JSON.parse(readFileSync(new URL('../../../../../tests/fixtures/market/msft-companyfacts-excerpt.json', import.meta.url), 'utf8')));
  const all = normaliseCompanyFacts(real, { lender: false });

  it('keeps the original FY2016 profit and adds the restated one as a later version', () => {
    const versions = all.filter((s) => s.periodType === 'ANNUAL' && s.periodEnd === '2016-06-30');
    assert.equal(versions[0].items.netIncome, 16_798_000_000);
    assert.equal(versions.at(-1)!.items.netIncome, 20_539_000_000);
    assert.equal(versions.at(-1)!.filedAt, '2018-08-03');
    assert.ok(versions.every((v) => v.fiscalLabel === 'FY2016'));
  });
  it('does not compare revenue across the 2016 change of accounting standard', () => {
    const year = (end: string) => all.filter((s) => s.periodType === 'ANNUAL' && s.periodEnd === end).at(-1)!;
    assert.deepEqual([year('2016-06-30').items.revenue, year('2016-06-30').definitionBreaks, year('2015-06-30').items.revenue], [91_154_000_000, ['revenue'], 93_580_000_000]);
    assert.deepEqual(year('2017-06-30').items.revenue, 96_571_000_000);
  });
  it('quarters add up to the year as first reported', () => {
    const quarters = ['2017-09-30', '2017-12-31', '2018-03-31', '2018-06-30'].map((end) => all.find((s) => s.periodType === 'QUARTER' && s.periodEnd === end)!);
    const year = all.find((s) => s.periodType === 'ANNUAL' && s.periodEnd === '2018-06-30')!;
    assert.equal(quarters.reduce((n, q) => n + q.items.netIncome!, 0), year.items.netIncome);
    assert.deepEqual(quarters.map((q) => q.fiscalLabel), ['Q1 FY2018', 'Q2 FY2018', 'Q3 FY2018', 'Q4 FY2018']);
  });

  it('does not mistake the last twelve months in a quarterly report for a fiscal year', () => {
    const input = company();
    input.facts['us-gaap'].NetIncomeLoss.units.USD.push(flow('2024-07-01', E2, 9, q2));
    const all = normaliseCompanyFacts(input, { lender: false });
    assert.deepEqual(all.filter((s) => s.periodType === 'ANNUAL').map((s) => s.periodEnd), [E4]);
    assert.equal(quarter(input, E2)[0].items.revenue, 12);
  });
});

describe('Indian companies’ US reports', () => {
  const year = (y: number) => ({ accn: `A${y}`, fy: y - 1, fp: 'FY', form: '20-F', filed: `${y}-06-01` });
  const money = (y: number, val: number) => flow(`${y - 1}-04-01`, `${y}-03-31`, val, year(y));
  const at = (y: number, val: number, by = y) => stock(`${y}-03-31`, val, year(by));
  const filer = (tags: Record<string, Record<string, RawFact[]>>): CompanyFacts => companyFactsSchema.parse({ cik: 1, entityName: 'Test', facts: { 'ifrs-full': Object.fromEntries(Object.entries(tags).map(([tag, units]) => [tag, { units }])) } });
  const read = (input: CompanyFacts) => normaliseCompanyFacts(input, { lender: false, indianFiler: true });

  it('reads rupees, not the dollar translation beside them, even when dollars come first', () => {
    const [s] = read(filer({ Assets: { USD: [at(2025, 1)], INR: [at(2025, 85)] }, Revenue: { USD: [money(2025, 2)], INR: [money(2025, 170)] }, ProfitLoss: { USD: [money(2025, 3)] , INR: [money(2025, 40)] } }));
    assert.deepEqual([s.currency, s.items.revenue, s.items.netIncome, s.items.totalAssets, s.fiscalLabel], ['INR', 170, 40, 85, 'FY2025']);
  });
  it('keeps dollars for a company that reports only in dollars, and never borrows a stray rupee figure', () => {
    const [s] = read(filer({ Assets: { USD: [at(2025, 10)] }, ProfitLoss: { USD: [money(2025, 3)] }, FinanceCosts: { INR: [money(2025, 400)] } }));
    assert.deepEqual([s.currency, s.items.netIncome, s.items.interestExpense], ['USD', 3, undefined]);
  });
  it('gives no per-share figure or share count', () => {
    const input = filer({ Assets: { INR: [at(2025, 10)] }, ProfitLoss: { INR: [money(2025, 3)] }, DilutedEarningsLossPerShare: { 'INR/shares': [money(2025, 90)] } });
    input.facts.dei = { EntityCommonStockSharesOutstanding: { units: { shares: [stock('2025-03-31', 1000, year(2025))] } } };
    const [s] = read(input);
    assert.deepEqual([s.items.eps, s.items.sharesOutstanding], [undefined, undefined]);
  });
  it('treats total equity as the owners’ equity only while there are no minority owners', () => {
    const base = { Assets: { INR: [at(2024, 9), at(2025, 10)] }, ProfitLoss: { INR: [money(2024, 2), money(2025, 3)] } };
    const joined = read(filer({ ...base, Equity: { INR: [at(2024, 5), at(2025, 8)] }, EquityAttributableToOwnersOfParent: { INR: [at(2025, 7)] }, NoncontrollingInterests: { INR: [at(2025, 1)] } }));
    assert.deepEqual(joined.map((s) => [s.fiscalLabel, s.items.shareholdersEquity, s.definitionBreaks]), [['FY2024', 5, []], ['FY2025', 7, []]]);
    const unclear = read(filer({ ...base, Equity: { INR: [at(2025, 8)] }, NoncontrollingInterests: { INR: [at(2025, 1)] } }));
    assert.equal(unclear.at(-1)?.items.shareholdersEquity, undefined);
  });
});
