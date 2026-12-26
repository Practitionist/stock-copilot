import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { closeDb } from './auth.support.ts';
import { clearMarket, makeInstrument, statementItems } from '../fixtures/market/factories.ts';
import { addPrivateBanks, loadBankReports } from '@/server/market/bank-reports';
import { PRIVATE_SECTOR_BANKS } from '@/server/market/small-list';
import { answerFromRecordings, RECORDED_COMPANIES } from '../../scripts/seed/recorded.ts';
import { screenQuerySchema, type ResolvedBlock } from '@/contracts';
import { db } from '@/server/db';
import { newBoard } from '@/lib/board/rules';
import { resolveBoard } from '@/server/boards/resolve';
import { env } from '@/server/env';
import { loadCompany, marketService } from '@/server/market';
import { keptMarket } from '@/server/market/kept';
import { ingestMarketData } from '@/server/market/ingest';
import { resolveProvider } from '@/server/market/providers/router';
import { setSecFetcher } from '@/server/market/providers/sec/client';
import { saveStatements } from '@/server/market/statements';
import { readCompanyList, upsertInstruments } from '@/server/market/company-list';

const INDIAN = ['NSE:INFY', 'NSE:WIPRO', 'NSE:DRREDDY', 'NSE:HDFCBANK'];
before(async () => {
  await clearMarket();
  await upsertInstruments((await readCompanyList('')).filter((r) => [...INDIAN, 'NASDAQ:AMZN'].includes(r.id)));
  await makeInstrument({ id: 'NYSE:RDY', name: 'DR REDDYS LABORATORIES LTD', cik: '0001135951' });
  await makeInstrument({ id: 'NYSE:HDB', name: 'HDFC BANK LTD', cik: '0001144967' });
  await answerFromRecordings(env().DATABASE_URL);
  for (const id of [...INDIAN, 'NASDAQ:AMZN']) await ingestMarketData(id);
});
after(async () => { setSecFetcher(null); await closeDb(); });

const annual = async (id: string, key: string) => (await marketService.getMetrics(id, [key], { periodType: 'ANNUAL' }))[0];

describe('Indian companies from their US annual reports', () => {
  // Read by hand from the filed 20-F for the year to March 2025, in millions: revenue, net profit, total assets, and the year before.
  const FILED: [string, string, number[], number[]][] = [
    ['NSE:INFY', 'USD', [19_277, 3_158, 17_419], [18_562, 3_167, 16_523]],
    ['NSE:WIPRO', 'INR', [890_884, 131_354, 1_286_520], [897_603, 110_452, 1_152_459]],
    ['NSE:DRREDDY', 'INR', [325_535, 56_544, 492_989], [279_164, 55_684, 387_518]],
    ['NSE:HDFCBANK', 'INR', [2_190_128.1, 673_508.3, 48_187_671.1], [1_853_871.2, 622_656.6, 44_118_573]],
  ];
  it('match the filed report, in one currency', async () => {
    for (const [id, currency, now, before_] of FILED) {
      const lines = await marketService.getStatementLines(id, { limit: 20 });
      assert.deepEqual([...new Set(lines.map((l) => l.currency))], [currency]);
      assert.ok(lines.length >= 10);
      const read = (i: number) => [lines[i].values.revenue, lines[i].values.netIncome, lines[i].values.totalAssets].map((v) => v! / 1e6);
      assert.deepEqual([lines[0].periodEnd, lines[0].fiscalLabel, read(0), read(1)], ['2025-03-31', 'FY2025', now, before_], id);
      assert.match(lines[0].provenance.source, /^Annual report filed in the US \(Form 20-F\), (IFRS|US GAAP) accounts/);
      assert.equal(lines[0].provenance.licence, 'PUBLIC');
      assert.match(lines[0].provenance.sourceUrl ?? '', /^https:\/\/www\.sec\.gov\/Archives\/edgar\/data\//);
      assert.ok(lines.every((l) => l.values.eps === null && l.values.sharesOutstanding === null));
      assert.deepEqual(await marketService.getStatementLines(id, { periodType: 'QUARTER' }), []);
    }
  });
  it('give the parts of a sales-to-profit chart, and null where the report has no such line', async () => {
    const [wipro] = await marketService.getStatementLines('NSE:WIPRO', { limit: 1 });
    assert.deepEqual([wipro.values.grossProfit, wipro.values.operatingExpenses, wipro.values.ebit].map((v) => v! / 1e6), [273_082, 121_811, 151_271]);
    assert.deepEqual(wipro.derived, ['operatingExpenses']);
    const [bank] = await marketService.getStatementLines('NSE:HDFCBANK', { limit: 1 });
    assert.deepEqual([bank.values.costOfRevenue, bank.values.grossProfit, bank.values.operatingExpenses, bank.values.ebit], [null, null, null, null]);
  });
  it('are found first by name, on the Indian listing', async () => {
    for (const [q, id] of [['infosys', 'NSE:INFY'], ['dr reddy', 'NSE:DRREDDY'], ['hdfc bank', 'NSE:HDFCBANK'], ['wipro', 'NSE:WIPRO']]) {
      const [first] = await marketService.searchInstruments(q);
      assert.deepEqual([first.id, first.coverage], [id, true]);
    }
    assert.equal((await marketService.searchInstruments('RDY'))[0].id, 'NYSE:RDY');
  });
  it('say what the figures are and what is missing', async () => {
    const bank = (await marketService.getCompany('NSE:HDFCBANK'))!;
    const gaps = bank.dataGaps.join('\n');
    for (const text of [/Form 20-F\), prepared under US GAAP/, /share count are not shown/, /merged into HDFC Bank in July 2023/, /year to 2026-03-31 has been filed/]) assert.match(gaps, text);
    assert.deepEqual([bank.instrument.entityType, bank.instrument.sector], ['BANK', 'Financials']);
    assert.match((await annual('NSE:HDFCBANK', 'pe')).reason ?? '', /share count/);
    const unit = (await marketService.getCompany('NYSE:HDB'))!;
    assert.match(unit.dataGaps.join('\n'), /shown under NSE:HDFCBANK/);
  });
  it('give HDFC Bank its lender measures from its Indian reports, and never two rulebooks in one series', async () => {
    const points = await marketService.getMetrics('NSE:HDFCBANK', ['gross_npa', 'net_npa', 'nim', 'casa', 'roe'], { periodType: 'ANNUAL' });
    // The US report would give 1.31 for bad loans in 2025.
    const at = (key: string, year: number) => points.find((p) => p.key === key && p.periodEnd.startsWith(String(year)))?.value;
    assert.deepEqual([at('gross_npa', 2026), at('gross_npa', 2025), at('net_npa', 2026), at('nim', 2026), at('casa', 2025), at('roe', 2026)], [1.15, 1.33, 0.38, 3.5, 34.8, 14.29]);
    assert.ok(points.every((p) => p.stated && p.formulaVersion === 'stated@1' && p.provenance?.licence === 'PUBLIC' && /^Annual report 20\d\d-\d\d, HDFC Bank, page \d+$/.test(p.provenance.source) && /^https:\/\/www\.hdfc\.bank\.in\/.+\.pdf#page=\d+$/.test(p.provenance.sourceUrl ?? '')));
    assert.equal((await annual('NSE:HDFCBANK', 'net_income')).stated, undefined);
    assert.ok((await marketService.getMetrics('NSE:HDFCBANK', ['roce'])).every((m) => m.status === 'NOT_APPLICABLE'));
  });
  it('load the other private banks, and mark every listed one of them as such', async () => {
    const few = await db.instrument.count();
    assert.deepEqual(await loadBankReports(), { tagged: 1, loaded: 1 }, 'only the banks that are there');
    assert.deepEqual((await addPrivateBanks()).sort(), PRIVATE_SECTOR_BANKS.filter((b) => b !== 'NSE:HDFCBANK').sort()); assert.deepEqual(await addPrivateBanks(), []);
    assert.equal(await db.instrument.count(), few + 19);
    assert.deepEqual(await loadBankReports(), { tagged: 20, loaded: 7 });
    const banks = await db.instrument.findMany({ where: { industry: 'Private sector bank' } });
    assert.deepEqual([banks.length, banks.filter((b) => b.coverage).map((b) => b.symbol).sort()], [20, ['AXISBANK', 'HDFCBANK', 'ICICIBANK', 'IDFCFIRSTB', 'INDUSINDBK', 'KOTAKBANK', 'RBLBANK']]);
    const [axis] = await marketService.getMetrics('NSE:AXISBANK', ['gross_npa'], { limit: 1 });
    assert.deepEqual([axis.value, axis.stated?.label], [1.24, 'Gross non-performing advances to Gross Advances']);
    const rank = { ...newBoard('Banks', ['NSE:HDFCBANK', 'NSE:AXISBANK', 'NSE:KOTAKBANK', 'NSE:RBLBANK']), blocks: [
      { id: 'b1', type: 'chart' as const, kind: 'rank' as const, metricKeys: ['provision_coverage'] }, { id: 'b2', type: 'compare' as const, over: 'latest' as const, metricKeys: ['provision_coverage', 'credit_cost', 'nim'] }, { id: 'b3', type: 'chart' as const, kind: 'line' as const, metricKeys: ['gross_npa'] }] };
    const moved = { ...rank, blocks: [2022, 2024].map((since, i) => ({ id: `c${i}`, type: 'chart' as const, kind: 'rank' as const, metricKeys: ['net_npa'], since, until: 2026 })) }, [over, later] = (await resolveBoard({ id: 'x', board: moved, version: 1, updatedAt: new Date() } as never, null)).blocks;
    assert.deepEqual(over.cautions, ['HDFC Bank merged with HDFC Ltd in July 2023, so the years before and after are not like for like.']); assert.equal(later.cautions, undefined);
    const [order, table, lines] = (await resolveBoard({ id: 'x', board: rank, version: 1, updatedAt: new Date() } as never, null)).blocks as [Extract<ResolvedBlock, { type: 'chart' }>, Extract<ResolvedBlock, { type: 'compare' }>, Extract<ResolvedBlock, { type: 'chart' }>];
    assert.deepEqual(order.data!.series.map((s) => [s.companyId.slice(4), Boolean(s.apart)]), [['RBLBANK', false], ['AXISBANK', false], ['HDFCBANK', false], ['KOTAKBANK', true]]);
    const cells = Object.fromEntries((table.data as Extract<typeof table.data, { over: 'latest' }>).rows.map((r) => [r.metricKey, Object.fromEntries(r.cells.map((c) => [c.companyId.slice(4), c.note ?? '']))]));
    assert.equal(cells.provision_coverage.KOTAKBANK, 'measured another way'); assert.equal(cells.nim.HDFCBANK, ''); assert.equal(cells.credit_cost.HDFCBANK, 'worked out by us from its accounts');
    const hdfc = lines.data!.series.find((s) => s.companyId === 'NSE:HDFCBANK')!;
    assert.deepEqual(hdfc.sources!.slice(-2).map((s) => s?.source), ['Annual report 2025-26, HDFC Bank, page 400', 'Annual report 2025-26, HDFC Bank, page 400']); assert.match(hdfc.sources![0]!.source, /page \d+$/);
    const nim = (await marketService.getMetrics('NSE:RBLBANK', ['nim'], { limit: 1 }))[0]; assert.match(nim.stated!.alsoFrom!.sourceUrl, /#page=6$/);
    // The ratios are all we hold of it, so its accounts are said to be missing and its own report can still be added.
    try { assert.match((await marketService.getCompany('NSE:AXISBANK'))!.dataGaps.join('\n'), /Financial statements: [\s\S]+as the bank states them itself/); }
    finally { await db.instrument.deleteMany({ where: { id: { in: PRIVATE_SECTOR_BANKS.filter((b) => b !== 'NSE:HDFCBANK') } } }); }
  });
  it('say on a chart of changes that HDFC Bank merged in between', async () => {
    const board = { ...newBoard('Growth', ['NSE:HDFCBANK', 'NSE:WIPRO']), blocks: [{ id: 'b1', type: 'chart' as const, kind: 'rank' as const, metricKeys: ['revenue_growth_yoy'], since: 2023, until: 2025 }] };
    const year = { ...board, blocks: [{ ...board.blocks[0], since: undefined, until: 2024 }] }, [one] = (await resolveBoard({ id: 'x', board: { ...year, companyIds: ['NSE:HDFCBANK', 'NSE:WIPRO'] }, version: 1, updatedAt: new Date() } as never, null)).blocks;
    // Growth of one year still sets two years against each other.
    assert.match((one.cautions ?? []).join(), /the merger with HDFC Ltd in July 2023/);
    const [b] = (await resolveBoard({ id: 'x', board, version: 1, updatedAt: new Date() } as never, null)).blocks;
    assert.ok(b.data, b.reason ?? ''); assert.match((b.cautions ?? []).join(), /the merger with HDFC Ltd in July 2023/);
  });
  it('say beside the growth of HDFC Bank that it merged, wherever it is read from', async () => {
    const growth = await keptMarket.getMetrics('NSE:HDFCBANK', ['revenue_growth_yoy', 'net_margin'], { periodType: 'ANNUAL' });
    const said = growth.filter((m) => m.caution).map((m) => `${m.key} ${m.periodEnd.slice(0, 4)}`).sort();
    assert.deepEqual(said, ['revenue_growth_yoy 2024', 'revenue_growth_yoy 2025']);
    assert.match(growth.find((m) => m.caution)!.caution!, /the merger with HDFC Ltd in July 2023/);
    const [shared] = await keptMarket.getHistory(['NSE:HDFCBANK'], ['revenue_cagr_3y'], ['ANNUAL']);
    assert.ok(shared.points.find((m) => m.periodEnd.startsWith('2025'))!.caution);
    assert.ok((await keptMarket.getMetrics('NSE:WIPRO', ['revenue_growth_yoy'])).every((m) => !m.caution));
  });
  it('carry the currency of the accounts, which for Infosys is not the share’s', async () => {
    const [infosys, wipro, margin] = [await annual('NSE:INFY', 'revenue'), await annual('NSE:WIPRO', 'revenue'), await annual('NSE:INFY', 'operating_margin')];
    assert.deepEqual([infosys.value, infosys.currency, infosys.status], [19_277_000_000, 'USD', 'OK']);
    assert.deepEqual([wipro.value, wipro.currency], [890_884_000_000, 'INR']);
    assert.equal(margin.currency, null);
    const company = (await marketService.getCompany('NSE:INFY'))!;
    assert.equal(company.instrument.currency, 'INR');
    assert.match(company.dataGaps.join('\n'), /reports in US dollars, so amounts are shown in US dollars/);
  });
  it('gives the company page the same statements, flags and quote as asking for each', async () => {
    for (const id of ['NSE:INFY', 'NSE:HDFCBANK', 'NASDAQ:AMZN']) {
      const page = (await loadCompany(id))!;
      const [annual, quarterly, flags, metrics, quote] = await Promise.all([marketService.getStatementLines(id, { limit: 8 }), marketService.getStatementLines(id, { periodType: 'QUARTER', limit: 13 }), marketService.getRedFlags(id), marketService.getMetrics(id), marketService.getQuote(id)]);
      assert.deepEqual([page.annual, page.quarterly, page.company.redFlags, page.company.quote], [annual, quarterly, flags, quote]);
      assert.deepEqual(page.company.metrics.flatMap((m) => m.history).length, metrics.filter((p) => page.company.metrics.some((m) => m.definition.key === p.key)).length);
    }
  });
  it('are not ranked against rupee amounts in the screener', async () => {
    const { rows, missingData } = await marketService.runScreen(screenQuerySchema.parse({ country: 'IN', sort: { metricKey: 'revenue', direction: 'desc' } }));
    assert.deepEqual(rows.map((r) => r.instrument.id), ['NSE:HDFCBANK', 'NSE:WIPRO', 'NSE:DRREDDY', 'NSE:INFY']);
    assert.deepEqual([rows[3].values.revenue, missingData], [null, 1]);
    assert.match(rows[3].reasons?.revenue ?? '', /US dollars/);
  });
  it('add nothing the second time', async () => {
    const again = await ingestMarketData('NSE:HDFCBANK');
    assert.deepEqual([again.statementsAdded, again.statementsCorrected, again.newFilingIds], [0, 0, []]);
  });
});

describe('statement lines', () => {
  it('count only fiscal years for a company that also reports the last twelve months', async () => {
    const ends = (await marketService.getStatementLines('NASDAQ:AMZN', { limit: 20 })).map((l) => l.periodEnd.slice(5));
    assert.deepEqual([...new Set(ends)], ['12-31']);
  });
  it('are empty for an unknown company and hide fixture rows from production', async () => {
    assert.deepEqual(await marketService.getStatementLines('NSE:NOPE'), []);
    const { id } = await makeInstrument();
    await saveStatements(id, 'fixture', 'TEST', [{ basis: 'CONSOLIDATED', periodType: 'ANNUAL', periodEnd: '2025-12-31', fiscalLabel: 'FY2025', currency: 'USD', items: statementItems(), source: 'fixture', sourceUrl: null, filedAt: null, filingRef: null }]);
    assert.equal((await marketService.getStatementLines(id)).length, 1);
  });
});

it('a US listing keeps its own figures, and a US unit of an Indian company has none', async () => {
  const provider = async (id: string) => resolveProvider('statements', await db.instrument.findUniqueOrThrow({ where: { id } })).provider?.id ?? null;
  assert.deepEqual([await provider('NASDAQ:AMZN'), await provider('NYSE:RDY'), await provider('NSE:DRREDDY')], ['sec-edgar', null, 'sec-edgar']);
  assert.equal(RECORDED_COMPANIES.length, 12);
});
