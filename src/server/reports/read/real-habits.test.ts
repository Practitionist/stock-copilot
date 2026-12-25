import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ReadReport } from '../../../contracts/report.ts';
import { openPages } from '../../../../tests/fixtures/reports/open.ts';
import { drawPdf, type Draw } from '../../../../tests/fixtures/reports/pdf.ts';
import { pageOf, print, type Row, type Statement, type Style } from '../../../../tests/fixtures/reports/print.ts';
import { checksOf } from '../checks.ts';
import { accountsOf } from '../figures.ts';
import { closeUp, statementNamed, unitIn } from './headings.ts';
import { readReport } from './read.ts';

/** Habits seen in ten real annual reports of two companies that the drawn ones did not have. The figures here are made up. */
const HEADS = [['As at', 'March 31, 2025'], ['As at', 'March 31, 2024']];
const page = (title: string[], rows: Row[], over: Partial<Statement> = {}, style: Partial<Style> = {}, more: Draw[] = []) => pageOf([...print({ top: title, heads: HEADS, rows, ...over }, style), ...more]);
const read = async (...pages: ReturnType<typeof pageOf>[]) => readReport(await openPages(drawPdf(pages)));
const year = (r: ReadReport, basis = 'CONSOLIDATED', end = '2025-03-31') => accountsOf(r).find((a) => a.basis === basis)?.items.get(end) ?? {};
const failed = (r: ReadReport) => accountsOf(r).flatMap((a) => checksOf(a)).filter((c) => c.status === 'FAILED').map((c) => c.label);

const ASSETS: Row[] = [{ label: 'ASSETS' }, { label: 'Non-current assets' }, { label: 'Property, plant and equipment', note: '4', values: [4000, 3500] }, { label: 'Total non-current assets', values: [4000, 3500] }, { label: 'Current assets' }, { label: 'Inventories', note: '5', values: [2000, 1500] }, { label: 'Trade receivables', note: '6', values: [3000, 3000] }, { label: 'Total current assets', values: [5000, 4500] }, { label: 'Total assets', values: [9000, 8000] }];
const EQUITY: Row[] = [{ label: 'EQUITY AND LIABILITIES' }, { label: 'EQUITY' }, { label: 'Equity share capital', note: '7', values: [1000, 1000] }, { label: 'Other equity', note: '8', values: [5000, 4400] }, { label: 'Total equity', values: [6000, 5400] }];
const OWED: Row[] = [{ label: 'LIABILITIES' }, { label: 'Non-current liabilities' }, { label: 'Borrowings', note: '9', values: [1000, 900] }, { label: 'Total non-current liabilities', values: [1000, 900] }, { label: 'Current liabilities' }, { label: 'Trade payables', note: '10', values: [2000, 1700] }, { label: 'Total current liabilities', values: [2000, 1700] }, { label: 'Total liabilities', values: [3000, 2600] }, { label: 'Total equity and liabilities', values: [9000, 8000] }];
const BALANCE = [...ASSETS, ...EQUITY, ...OWED];
const CASH: Row[] = [{ label: 'Cash flows from operating activities' }, { label: 'Profit for the year', values: [900, 800] }, { label: 'Net cash generated from operating activities', values: [900, 800] }, { label: 'Cash flows from investing activities' }, { label: 'Payment for purchase of property, plant and equipment', values: [-500, -400] }, { label: 'Net cash used in investing activities', values: [-500, -400] }, { label: 'Cash flows from financing activities' }, { label: 'Payment of dividend', values: [-300, -200] }, { label: 'Net cash used in financing activities', values: [-300, -200] }, { label: 'Net increase in cash and cash equivalents during the year', values: [100, 200] }];

describe('titles', () => {
  it('reads one with space between its letters', async () => {
    for (const [t, kind] of [['C O N S O L I D AT E D B A L A N C E S H E E T', 'balance'], ['STA NDA LONE PROFIT A ND LOSS ACCOUNT', 'income'], ['S TA N D A L O N E C A S H F L O W S TAT E M E N T', 'cash'], ['B A L A N C E S H E E T A S AT M A R C H 3 1 , 2 0 2 5', 'balance']] as const) assert.equal(statementNamed(t), kind, t);
    assert.equal(closeUp('CONSOLIDATED BA L A NCE SHEE T'), 'CONSOLIDATED BALANCE SHEET');
    // Letters that are no such heading stay as they are.
    for (const t of ['A B C D E F', 'I T C L T D', 'Balance sheet of a bank', 'BALANCE SHEET']) assert.equal(closeUp(t), t);
    const got = await read(page(['C O N S O L I D AT E D B A L A N C E S H E E T', 'Rs. in crore'], BALANCE));
    assert.deepEqual([got.tables[0]?.title, got.tables[0]?.basis, year(got).totalAssets], ['CONSOLIDATED BALANCE SHEET', 'CONSOLIDATED', 9000e7]);
  });
  it('reads one printed up the side of the table, with its unit', async () => {
    const side: Draw[] = [{ x: 20, y: 500, text: 'Consolidated Balance Sheet', size: 20, up: true }, { x: 32, y: 500, text: '(Rs. in millions, except share and per share data)', up: true }];
    const got = await read(page([], BALANCE, {}, {}, side));
    assert.deepEqual([got.tables[0]?.basis, got.tables[0]?.unit?.factor, year(got).totalAssets], ['CONSOLIDATED', 1e6, 9000e6]);
  });
  it('does not choose between two titles at the side', async () => {
    const got = await read(page([], BALANCE, {}, {}, [{ x: 20, y: 500, text: 'Balance Sheet', up: true }, { x: 32, y: 500, text: 'Statement of Cash Flows', up: true }]));
    assert.equal(got.tables.length, 0);
  });
  it('takes the plural', () => { for (const t of ['Consolidated Statements of Cash Flows', 'Standalone Cash Flow Statements']) assert.equal(statementNamed(t), 'cash', t); assert.equal(statementNamed('Statements of Profit and Loss'), 'income'); });
  it('takes the accounts from the heading of the page, also in the singular', async () => {
    const got = await read(page(['CONSOLIDATED FINANCIAL STATEMENT UNDER IND AS', 'Balance Sheet', 'Rs. in crore'], BALANCE));
    assert.deepEqual([got.tables[0].basis, got.tables[0].basisStated], ['CONSOLIDATED', true]);
  });
});

it('knows thousands however the mark is printed', () => { for (const t of ["(` in '000)", '(₹ in ‘000)', '(C in ’000)', '(000s omitted)', "Rs. in '000s"]) assert.equal(unitIn(t)?.factor, 1000, t); });

describe('figures and what stands around them', () => {
  it('does not take a page number under the last column for a figure', async () => {
    const foot = (n: string): Draw[] => [{ x: 400, y: 800, text: 'Integrated Annual Report 2024-25' }, { x: 540, y: 800, text: n, right: true }];
    const got = await read(page(['Consolidated Balance Sheet', 'Rs. in crore'], [...ASSETS, ...EQUITY], {}, {}, foot('12')), page(['Consolidated Balance Sheet', 'Rs. in crore'], OWED, {}, {}, foot('13')));
    assert.deepEqual([failed(got), got.tables[0].pages, got.tables[0].rows.filter((r) => /Annual Report/.test(r.label)).length], [[], [1, 2], 0]);
  });
  it('keeps rows apart when each figure stands in the middle of its label', async () => {
    const got = await read(page(['Consolidated Statement of Cash Flows', 'Rs. in crore'], [{ label: 'Cash flows from operating activities' }, { label: 'Profit for the year', values: [900, 800] },
      { label: 'Gain on sale of property, plant and equipment, net', values: [-39, -60] }, { label: 'Depreciation, amortisation and impairment expense', values: [291, 295] }, { label: '(Increase)/Decrease in inventories', values: [18, 21] }, { label: '(Increase)/Decrease in other financial assets and other assets', values: [-20, 66] }, { label: 'Net cash generated from operating activities', values: [1150, 1122] },
      { label: 'Cash flows from investing activities' }, { label: 'Payment for purchase of property, plant and equipment', values: [-500, -400] }, { label: 'Net cash used in investing activities', values: [-500, -400] }, { label: 'Cash flows from financing activities' }, { label: 'Net cash used in financing activities', values: [-300, -200] }], {}, { labelWidth: 120, figuresOn: 'middle' }));
    assert.deepEqual(got.tables[0].rows.slice(1, 5).map((r) => [r.label, r.cells[0]?.text]), [['Gain on sale of property, plant and equipment, net', '(39)'], ['Depreciation, amortisation and impairment expense', '291'], ['(Increase)/Decrease in inventories', '18'], ['(Increase)/Decrease in other financial assets and other assets', '(20)']]);
    assert.deepEqual([year(got).operatingCashFlow, year(got).capex], [1150e7, 500e7]);
  });
  it('keeps a heading when the line under it only points to a note', async () => {
    const got = await read(page(['Consolidated Profit and Loss Account', 'Rs. in crore'], [{ label: 'Interest earned', values: [5000, 4000] }, { label: 'Other income', values: [50, 40] }, { label: 'Interest expended', values: [2000, 1800] }, { label: 'Provisions and contingencies', values: [100, 90] }, { label: 'Net profit for the year', values: [900, 800] }, { label: 'Earnings per equity share (Face value Rs. 1 per share)' }, { label: '[Refer Schedule 18 (4)]' }, { label: 'Basic', values: [79.25, 66.8], decimals: 2 }]));
    assert.equal(year(got).eps, 79.25);
    // What a what-if about a bank starts from. Both parts are printed.
    assert.equal(year(got).netInterestIncome, 3000e7);
  });
  it('keeps the two or three note numbers of a page out of the labels', async () => {
    const got = await read(page(['Consolidated Statement of Cash Flows', 'Rs. in crore'], CASH.map((r) => (/dividend/.test(r.label) ? { ...r, note: '23' } : r))));
    assert.equal(got.tables[0].rows.find((r) => /dividend/.test(r.label))?.label, 'Payment of dividend');
  });
  it('shows a mark for a tiny amount as it is printed, and does not make a heading of its row', async () => {
    const mark: Draw[] = [{ x: 540, y: 0, text: '^', right: true }];
    const draws = print({ top: ['Consolidated Balance Sheet', 'Rs. in crore'], heads: HEADS, rows: [...ASSETS.slice(0, 3), { label: 'Derivative assets', values: [null] }, ...ASSETS.slice(3), ...EQUITY, ...OWED] });
    const y = draws.find((d) => d.text === 'Derivative assets')!.y;
    const got = await read(pageOf([...draws, { ...mark[0], y }]));
    const row = got.tables[0].rows.find((r) => r.label === 'Derivative assets');
    assert.deepEqual([row?.cells.map((c) => [c?.text, c?.value]), got.tables[0].rows.some((r) => r.under.some((u) => /Derivative/.test(u))), failed(got)], [[['-', 0], ['^', null]], false, []]);
  });
});

describe('a bank whose group owns an insurer', () => {
  const bank = (more: Row[]): Row[] => [{ label: 'CAPITAL AND LIABILITIES' }, { label: 'Capital', values: [100, 100] }, { label: 'Reserves and surplus', values: [900, 800] }, { label: 'Minority interest', values: [50, 40] }, { label: 'Deposits', values: [6000, 5000] }, { label: 'Borrowings', values: [1000, 900] }, { label: 'Other liabilities and provisions', values: [450, 360] }, ...more, { label: 'Total', values: [9000, 7700] },
    { label: 'ASSETS' }, { label: 'Cash and balances with Reserve Bank of India', values: [500, 400] }, { label: 'Balances with banks and money at call and short notice', values: [500, 300] }, { label: 'Investments', values: [2000, 2000] }, { label: 'Advances', values: [6000, 5000] }, { label: 'Total', values: [9000, 7700] }, { label: 'Contingent liabilities', values: [7000, 6500] }];
  const TITLE = ['Consolidated Balance Sheet', 'Rs. in crore'];
  it('counts what it owes to policyholders', async () => {
    const got = await read(page(TITLE, bank([{ label: "Policyholders' funds", values: [500, 500] }])));
    assert.deepEqual([got.entityType, year(got).totalLiabilities, year(got).shareholdersEquity, failed(got)], ['BANK', 7950e7, 1000e7, []]);
  });
  it('leaves the sum out when it does not know a row', async () => assert.equal(year(await read(page(TITLE, bank([{ label: 'Something nobody has printed before', values: [500, 500] }])))).totalLiabilities, undefined));
});

describe('group accounts printed twice', () => {
  const RULES = (name: string) => [`Consolidated financial statements under ${name}`, 'Consolidated Balance Sheet', 'Rs. in crore'];
  const international = BALANCE.map((r) => ({ ...r, values: r.values?.map((v) => (v ?? 0) + 7) }));
  it('reads the ones under Indian rules, wherever they stand, and says so', async () => {
    for (const pages of [[page(RULES('Ind AS'), BALANCE), page(RULES('IFRS'), international)], [page(RULES('IFRS'), international), page(RULES('Ind AS'), BALANCE)]]) {
      const got = await read(...pages);
      assert.equal(year(got).totalAssets, 9000e7);
      assert.match(got.notes.join(), /also has accounts under international rules/);
    }
  });
  it('does not fill a gap in one set from the other', async () => {
    const got = await read(page(RULES('Ind AS'), BALANCE), page(['Consolidated financial statements under IFRS', 'Consolidated Statement of Cash Flows', 'Rs. in crore'], CASH));
    assert.deepEqual([year(got).totalAssets, year(got).operatingCashFlow], [9000e7, undefined]);
  });
  it('reads IFRS accounts when there are no others', async () => assert.equal(year(await read(page(RULES('IFRS'), BALANCE))).totalAssets, 9000e7));
});

describe('years that cannot be compared', () => {
  const TITLE = ['Consolidated Statement of Cash Flows', 'Rs. in crore'];
  it('says in which year another business was merged in', async () => {
    const got = await read(page(TITLE, [...CASH, { label: 'Cash and cash equivalents acquired on amalgamation', values: [null, 540] }]));
    assert.deepEqual(got.notes.filter((n) => /like for like/.test(n)), ['In FY2024 the company took over another business (“Cash and cash equivalents acquired on amalgamation”). Growth in that year is not like for like.']);
    assert.doesNotMatch((await read(page(TITLE, CASH))).notes.join(), /like for like/);
  });
  it('names a bonus or a split when only earnings per share differ between two reports', async () => {
    const got = await read(page(['Consolidated Statement of Profit and Loss', 'Rs. in crore'], [{ label: 'Revenue from operations', values: [5000, 4000] }, { label: 'Other income', values: [50, 40] }, { label: 'Profit for the year', values: [900, 800] }, { label: 'Earnings per equity share' }, { label: 'Basic', values: [12.5, 11.25], decimals: 2 }]));
    const [a] = accountsOf(got), items = { revenue: 4000e7, netIncome: 800e7, eps: 22.5 };
    const said = (other: object) => checksOf(a, [{ title: 'Annual report 2024', basis: 'CONSOLIDATED', end: '2024-03-31', items: { ...items, ...other } }]).find((c) => c.status === 'FAILED')?.detail;
    assert.match(said({})!, /number of shares changed, for example by a bonus issue or a split/);
    assert.match(said({ revenue: 4100e7 })!, /may have restated the year/);
  });
});

/** Found in the reports of three more companies, read cold: nothing was wrong, a third of the figures was missing. */
describe('habits of other companies', () => {
  const bare = (rows: Row[]) => rows.map((r) => (/^Total (?:non-)?current|^Total liabilities$|^Total equity$/i.test(r.label) ? { ...r, label: '' } : r));
  const TITLE = ['Consolidated Balance Sheet', 'Rs. in crore'];
  it('takes a sum printed without a name for the total of its section, when it is', async () => {
    const got = await read(page(TITLE, [...bare(ASSETS), ...bare(EQUITY), ...bare(OWED).filter((r) => r.values?.[0] !== 3000)]));
    const { currentAssets, currentLiabilities, totalLiabilities, shareholdersEquity } = year(got);
    assert.deepEqual([currentAssets, currentLiabilities, totalLiabilities, shareholdersEquity, failed(got)], [5000e7, 2000e7, 3000e7, 6000e7, []]);
  });
  it('leaves it alone when it is not that sum', async () => {
    const rows = bare(ASSETS).map((r) => (r.values?.[0] === 5000 ? { ...r, values: [5001 + 40, 4500] } : r));
    assert.equal(year(await read(page(TITLE, [...rows, ...EQUITY, ...OWED]))).currentAssets, undefined);
  });
  it('knows a heading whose number touches it', async () => {
    const rows = bare(BALANCE).map((r) => (r.label === 'Current liabilities' ? { label: '(2)Current liabilities' } : r));
    assert.equal(year(await read(page(TITLE, rows))).currentLiabilities, 2000e7);
  });

  const INCOME = ['Consolidated Statement of Profit and Loss', 'Rs. in crore'];
  const PROFIT: Row[] = [{ label: 'Profit before tax', values: [900, 800] }, { label: 'Tax expense' }, { label: 'Current tax', values: [200, 180] }, { label: 'Deferred tax', values: [20, 10] }, { label: 'Total tax expense', values: [220, 190] }, { label: 'Profit after tax', values: [680, 610] }];
  it('adds up revenue that is printed only in parts, when they and other income give the total', async () => {
    const parts = (total: number[]): Row[] => [{ label: 'REVENUE FROM OPERATIONS' }, { label: 'Revenue from Sale of Products', values: [4000, 3500], indent: 1 }, { label: 'Revenue from Sale of Services', values: [300, 200], indent: 1 }, { label: 'Other Operating Revenue', values: [50, 40], indent: 1 }, { label: 'Other Income', values: [100, 90] }, { label: 'Total Income (I)', values: total }, { label: 'EXPENSES' }, { label: 'Cost of materials consumed', values: [3000, 2700] }, { label: 'Other expenses', values: [350, 160] }, { label: 'Total Expenses (II)', values: [3350, 2860] },
      { label: 'EARNINGS BEFORE INTEREST, TAX, DEPRECIATION AND AMORTISATION (EBITDA) (I-II)', values: [1100, 970] }, { label: 'Finance costs', values: [80, 70] }, { label: 'Depreciation and amortisation expense', values: [120, 100] }, ...PROFIT];
    const got = year(await read(page(INCOME, parts([4450, 3830]))));
    // Interest and depreciation stand below the total of expenses here, so the first is not taken off again and the second still is.
    assert.deepEqual([got.revenue, got.ebit], [4350e7, (4350 - 3350 - 120) * 1e7]);
    assert.equal(year(await read(page(INCOME, parts([4550, 3830])))).revenue, undefined);
  });
  it('is not misled by numerals that end a label', async () => {
    const got = await read(page(INCOME, [{ label: '(I) Revenue from operations', note: '30', values: [5000, 4000] }, { label: '(II) Other income', note: '31', values: [50, 40] }, { label: '(III) Total income (I + II)', values: [5050, 4040] }, { label: '(IV) Total expenses (IV)', note: '36', values: [4150, 3240] }, { label: '(V) Profit before exceptional items and tax (III - IV)', values: [900, 800] }, { label: '(VI) Exceptional items', note: '55', values: [null, null] }, ...['Profit of one part (III - IV)', 'Profit of two part (III - IV)', 'Profit of six part (III - IV)'].map((label) => ({ label, values: [900, 800] })), { label: '(VII) Profit before tax (V - VI)', values: [900, 800] }, { label: '(VIII) Total tax expense (VIII)', note: '38', values: [220, 190] }, { label: '(IX) Profit for the year (VII - VIII)', values: [680, 610] }], {}, {}, [{ x: 45, y: 86, text: 'Accounts for the year that ended March 31, 2025' }]));
    assert.deepEqual([year(got).revenue, year(got).netIncome], [5000e7, 680e7]);
  });
  it('takes the owners’ share under its own heading, below other comprehensive income', async () => {
    const got = await read(page(INCOME, [{ label: 'Revenue from operations', values: [5000, 4000] }, { label: 'Other income', values: [50, 40] }, ...PROFIT, { label: 'Other comprehensive income' }, { label: 'Exchange differences', values: [7, 5], indent: 1 }, { label: 'Profit for the year attributable to:', indent: 1 }, { label: '- Owners of the Company', values: [660, 600], indent: 1 }, { label: '- Non-controlling interest', values: [20, 10], indent: 1 }, { label: 'Other comprehensive income attributable to:', indent: 1 }, { label: '- Owners of the Company', values: [6, 4], indent: 1 }]));
    assert.equal(year(got).netIncome, 660e7);
  });
  it('keeps references such as “3 (a) & 3 (b)” out of a label', async () => {
    const draws = print({ top: TITLE, heads: HEADS, rows: BALANCE });
    const { y } = draws.find((d) => /^Property/.test(d.text))!;
    // Wider than the other references, it starts to the left of them.
    const got = await read(pageOf([...draws.filter((d) => d.y !== y || d.x !== 335), { x: 305, y, text: '3 (a) & 3 (b) &' }, { x: 305, y: y + 5, text: '3 (c)', size: 5 }]));
    assert.equal(year(got).ppeNet, 4000e7);
  });
  it('reads two printed pages on one sheet, where the statement goes on in the right half', async () => {
    const half = (rows: Row[], x: number, title: string) => print({ top: [title, 'Rs. in crore'], heads: HEADS, rows }, {}, { x });
    for (const [a, b] of [[[...ASSETS, ...EQUITY], bare(OWED)], [ASSETS, [...EQUITY, ...OWED]]]) {
      const got = await read(pageOf([...half(a, 0, 'Consolidated Balance Sheet'), ...half(b, 595, 'Consolidated Balance Sheet (Contd.)')], { width: 1190 }));
      assert.deepEqual([year(got).totalAssets, year(got).totalDebt, year(got).currentLiabilities, failed(got)], [9000e7, 1000e7, 2000e7, []]);
    }
  });
  it('learns whose accounts they are from the line under the table', async () => {
    const got = await read(page(['Balance Sheet', 'Rs. in crore'], BALANCE, { foot: ['See accompanying notes to the Standalone Financial Statements', 'As per our report of even date attached', 'Chartered Accountants', 'Partner', 'Mumbai'] }));
    assert.deepEqual([got.tables[0].basis, got.tables[0].basisStated], ['STANDALONE', true]);
  });
});

describe('the number printed on a page', () => {
  const at = (n: string, x = 540): Draw[] => [{ x, y: 810, text: n, right: true }];
  const sheets = (numbers: string[]) => numbers.map((n, i) => page(['Consolidated Balance Sheet', 'Rs. in crore'], i ? OWED : [...ASSETS, ...EQUITY], {}, {}, n ? at(n) : []));
  it('is read when the pages agree on how far it is from their place in the file', async () => assert.deepEqual((await read(...sheets(['21', '22', '', '24']))).printed, { 1: '21', 2: '22' }));
  it('is not taken from one page, or from numbers that do not agree', async () => {
    assert.deepEqual((await read(...sheets(['21', '']))).printed, {});
    assert.deepEqual((await read(...sheets(['21', '30', '12', '7']))).printed, {});
  });
  it('covers both pages of a sheet that holds two', async () => {
    const two = (n: number) => pageOf([...print({ top: ['Consolidated Balance Sheet', 'Rs. in crore'], heads: HEADS, rows: BALANCE }), { x: 40, y: 810, text: String(n) }, { x: 1150, y: 810, text: String(n + 1), right: true }], { width: 1190 });
    assert.equal((await read(two(4), two(6), two(8))).printed?.['1'], '4-5');
  });
});

describe('where a blank is better than a guess', () => {
  const TITLE = ['Consolidated Balance Sheet', 'Rs. in crore'];
  const owed = (more: Row[]): Row[] => [{ label: 'Current liabilities' }, { label: 'Financial liabilities' }, { label: 'Borrowings', values: [100, 90], indent: 1 }, { label: 'Trade payables', values: [200, 180], indent: 1 }, { label: '', values: [300, 270] }, ...more, { label: 'Total equity and liabilities', values: [9000, 8000] }];
  it('a sum in the middle of a section is not the sum of the section', async () => {
    const got = year(await read(page(TITLE, [...ASSETS, ...EQUITY, ...owed([{ label: 'Other current liabilities', values: [50, 40] }, { label: '', values: [350, 310] }])])));
    assert.deepEqual([got.currentLiabilities, got.totalAssets], [undefined, 9000e7]);
    assert.equal(year(await read(page(TITLE, [...ASSETS, ...EQUITY, ...owed([])]))).currentLiabilities, 300e7);
  });
  it('titles beside the page that name both sets of accounts name neither', async () => {
    const beside = (...texts: string[]): Draw[] => texts.map((text, i) => ({ x: 20 + i * 12, y: 500, text, up: true }));
    const kinds = async (...texts: string[]) => (await read(page([], BALANCE, {}, {}, [...beside(...texts), { x: 60, y: 700, text: '(Rs. in crore)', up: true }]))).tables.map((t) => t.basis);
    assert.deepEqual(await kinds('Consolidated Balance Sheet', 'Standalone Balance Sheet'), []);
    assert.deepEqual(await kinds('Consolidated Balance Sheet', 'Consolidated Balance Sheet'), ['CONSOLIDATED']);
  });
  it('a last row with two small figures in a row is not a page number', async () => {
    const rows: Row[] = [{ label: 'Revenue from operations', values: [5000, 4000] }, { label: 'Other income', values: [50, 40] }, { label: 'Profit for the year', values: [900, 800] }, { label: 'Earnings per equity share' }, { label: 'Basic', values: [5, 6] }];
    assert.equal(year(readReport((await openPages(drawPdf([page(['Consolidated Statement of Profit and Loss', 'Rs. in crore'], rows)]))).map((p) => ({ ...p, page: 30 })))).eps, 5);
  });
  it('a page whose number does not follow the others keeps only its place in the file', async () => {
    const at = (n: string): Draw[] => [{ x: 540, y: 810, text: n, right: true }];
    const report = await read(...['21', '22', '23'].map((n) => page(['Notes', 'Rs. in crore'], ASSETS, {}, {}, at(n))), page(TITLE, BALANCE, {}, {}, at('30')));
    assert.deepEqual([report.tables[0].pages, report.printed], [[4], {}]);
  });
});

describe('the rules the accounts follow', () => {
  const INCOME: Row[] = [{ label: 'Revenue from operations', values: [5000, 4000] }, { label: 'Other income', values: [50, 40] }, { label: 'Profit before tax', values: [900, 800] }, { label: 'Profit for the year', values: [680, 610] }];
  const sheet = (rows: Row[], ...top: string[]) => page([...top, 'Rs. in crore'], rows);
  const IFRS = 'Consolidated financial statements under IFRS', AS = 'Consolidated financial statements under Ind AS';
  const B = 'Consolidated Balance Sheet', I = 'Consolidated Statement of Profit and Loss', C = 'Consolidated Statement of Cash Flows';
  const more = (rows: Row[], by: number) => rows.map((r) => ({ ...r, values: r.values?.map((v) => (v ?? 0) + by) }));
  const what = (r: ReadReport) => [year(r).totalAssets, year(r).revenue, year(r).operatingCashFlow].map((v) => v && v / 1e7);
  it('a report under IFRS that says so on one page only is read whole', async () => {
    const got = await read(sheet(BALANCE, IFRS, B), sheet(INCOME, I), sheet(CASH, C));
    assert.deepEqual(what(got), [9000, 5000, 900]);
    assert.doesNotMatch(got.notes.join(), /Indian rules/);
  });
  it('a statement goes on over a page that does not repeat them', async () => {
    const got = year(await read(sheet([...ASSETS, ...EQUITY], IFRS, B), sheet(OWED, B)));
    assert.deepEqual([got.totalAssets, got.totalDebt], [9000e7, 1000e7]);
  });
  it('two sets are not mixed, whichever pages say it', async () => {
    const twice = await read(sheet(BALANCE, AS, B), sheet(INCOME, I), sheet(CASH, C), sheet(more(BALANCE, 7), IFRS, B), sheet(more(INCOME, 7), I), sheet(more(CASH, 7), C));
    assert.deepEqual(what(twice), [9000, 5000, 900]);
    assert.match(twice.notes.join(), /We read the ones under Indian rules/);
    const silent = await read(sheet(BALANCE, B), sheet(INCOME, I), sheet(more(BALANCE, 7), IFRS, B), sheet(more(INCOME, 7), I), sheet(more(CASH, 7), C));
    assert.deepEqual(what(silent), [9007, 5007, 907]);
    assert.doesNotMatch(silent.notes.join(), /Indian rules/);
  });
});
