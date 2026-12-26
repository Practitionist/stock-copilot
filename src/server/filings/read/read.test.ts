import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CALL, CALL_WITH_LISTS, RESULTS, SLIDES, TRAPPED } from '../../../../tests/fixtures/documents/made-up.ts';
import { joinLines, withoutRepeats, type PageLines } from './lines.ts';
import { openingOf } from './opening.ts';
import { readDocument } from './read.ts';
import { recognise, titleFor } from './recognise.ts';
import { speakerOf } from './speakers.ts';

const pages = (text: string[][], wide = false): PageLines[] => text.map((lines, i) => ({ page: i + 1, lines, wide }));
const TODAY = '2026-12-25';
const read = (text: string[][], wide = false) => readDocument(pages(text, wide), TODAY);

describe('lines of a page', () => {
  it('puts a sentence that was cut by the page width together again, and keeps lists and tables apart', () => {
    assert.deepEqual(joinLines(['Our operating', 'margin for the quarter was 16.5%, an improvement of 0.5% compared to last quarter. We', 'will keep investing.', '• First point', '• Second point', 'Net sales 1,204 1,131', 'EBITDA 168 172']), ['Our operating margin for the quarter was 16.5%, an improvement of 0.5% compared to last quarter. We will keep investing.', '• First point', '• Second point', 'Net sales 1,204 1,131', 'EBITDA 168 172']);
    assert.deepEqual(joinLines(['A consulting-led, AI-', 'powered company']), ['A consulting-led, AI-powered company']);
    assert.deepEqual(joinLines(['Our Strategy', 'Key Highlights', 'Agenda']), ['Our Strategy', 'Key Highlights', 'Agenda']);
  });
  it('drops what stands at the edge of nearly every page, but keeps it on the first', () => {
    const got = withoutRepeats(pages(CALL));
    assert.deepEqual(got[0].lines, CALL[0]);
    assert.ok(got.slice(1).every((p) => !p.lines.some((l) => /^Page \d|^Example Pumps Limited$/.test(l))));
    assert.equal(got[1].lines.length, CALL[1].length - 3);
  });
});

describe('who speaks', () => {
  const said = (text: string[][]) => read(text).chunks.map((c) => ({ page: c.page, who: speakerOf(c.section), text: c.text }));
  it('names each speaker and says whether it is management or an analyst', () => {
    const got = said(CALL);
    const by = (words: string) => got.find((c) => c.text.includes(words))!;
    assert.deepEqual(by('do not share that view').who, { name: 'Ravi Menon', role: 'management' });
    assert.deepEqual(by('drop to 10%').who, { name: 'Karan Vora', role: 'analyst' });
    assert.deepEqual(by('first question').who, { name: 'Moderator', role: 'moderator' });
    assert.equal(by('do not share that view').page, 3);
    assert.ok(read(CALL).chunks.some((c) => c.section === 'Ravi Menon, Chief Financial Officer (management)'));
    // One passage never holds the words of two people.
    assert.ok(got.every((c) => !(c.text.includes('losing') && c.text.includes('60%'))));
  });
  it('does not guess the role of someone the document does not introduce', () => { assert.deepEqual(said(TRAPPED).find((c) => c.text.includes('31%'))!.who, { name: 'Unlisted Person', role: null }); });
  it('also reads names on lines of their own', () => {
    const got = said(CALL_WITH_LISTS);
    assert.deepEqual(got.find((c) => c.text.includes('guidance'))!.who, { name: 'Dev Khanna', role: 'management' });
    assert.deepEqual(got.find((c) => c.text.includes('discretionary'))!.who, { name: 'Omar Sheikh', role: 'analyst' });
  });
  it('finds no speakers where nobody speaks', () => { assert.ok(read(RESULTS).chunks.every((c) => c.section === null)); assert.equal(speakerOf('Part II, Item 7. Management’s Discussion'), null); });
});

describe('text made to be slow', () => {
  it('is read in good time, whatever is on the lines', () => {
    const lines = ['Aa '.repeat(4000), `${'a'.repeat(9000)}:`, 'A'.repeat(9000), 'Mr. '.repeat(3000), '9 '.repeat(5000), 'the and of '.repeat(1500), 'quarter ended '.repeat(900), 'Moderator:', 'from the line of '.repeat(700), '•'.repeat(5000)];
    const start = process.cpuUsage(), { details, chunks } = readDocument(Array.from({ length: 60 }, (_, i) => ({ page: i + 1, lines })), TODAY);
    openingOf(details.type, chunks);
    const { user, system } = process.cpuUsage(start), ms = Math.round((user + system) / 1000);
    assert.ok(ms < 8000, `${ms} ms of work`);
  });
});

describe('what a document is', () => {
  it('works out the kind, the company, the period and the date', () => {
    assert.deepEqual(recognise(pages(CALL), TODAY), { type: 'TRANSCRIPT', company: 'Example Pumps Limited', periodEnd: '2026-09-30', date: '2026-10-21' });
    assert.deepEqual(recognise(pages(RESULTS), TODAY), { type: 'QUARTERLY_REPORT', company: 'Sample Foods Limited', periodEnd: '2026-06-30', date: '2026-07-18' });
    assert.deepEqual(recognise(pages(SLIDES, true), TODAY), { type: 'PRESENTATION', company: 'Example Pumps Limited', periodEnd: '2026-09-30', date: null });
    assert.deepEqual(recognise(pages(CALL_WITH_LISTS), TODAY), { type: 'TRANSCRIPT', company: 'Testware Limited', periodEnd: '2026-06-30', date: '2026-07-16' });
  });
  it('knows an annual report by its length and its parts', () => {
    const long = [['Example Pumps Limited', 'Annual Report 2025-26'], ...Array.from({ length: 80 }, (_, i) => [i === 40 ? 'Independent Auditor’s Report' : 'More about the year and what was done in it.'])];
    assert.deepEqual(recognise(pages(long), TODAY), { type: 'ANNUAL_REPORT', company: 'Example Pumps Limited', periodEnd: '2026-03-31', date: null });
  });
  it('says nothing it cannot see', () => { assert.deepEqual(recognise(pages([['Some notes about pumps and how they work.']]), TODAY), { type: 'OTHER', company: null, periodEnd: null, date: null }); });
  it('is not misled by the exchanges and helpers a filing names', () => {
    const cover = [['October 22, 2026', 'BSE Limited', 'National Stock Exchange of India Limited', 'BSE Limited', 'National Stock Exchange of India Limited', 'Dear Sir, please find the transcript of the call for the quarter ended 30th September, 2026.', 'For Example Pumps Limited'], ...CALL];
    const got = recognise(pages(cover), TODAY);
    assert.deepEqual([got.company, got.type, got.periodEnd], ['Example Pumps Limited', 'TRANSCRIPT', '2026-09-30']);
  });
  it('is not taken for the owner of a logo inside, and knows a deck by its foot, its site and what it repeats', () => {
    const slide = (n: number, ...lines: string[]) => [...lines, `${n} © 2026 Sample Systems`];
    const deck = [['Investor', 'Presentation', 'October 2026'], slide(2, 'We are Sample', 'FY27 Q2 Revenue $487.6M', 'Offices in India'), slide(3, 'Q2FY26 Q1FY27 Q2FY27'), ...Array.from({ length: 16 }, (_, i) => slide(i + 4, 'Q2 FY27: more', 'Q3 FY27 is ahead')), slide(20, 'Our partners', 'Ratings & Analytics Ltd'), slide(21, 'Q2FY26 Q1FY27 Q2FY27')];
    for (const origin of [{}, { site: 'www.samplesystems.com' }]) assert.deepEqual(recognise(pages(deck, true), TODAY, origin), { type: 'PRESENTATION', company: 'Sample Systems', periodEnd: '2026-09-30', date: null });
    // With nothing else to go by, nobody is guessed.
    const bare = deck.map((p) => p.filter((l) => !/Sample/.test(l)));
    assert.equal(recognise(pages(bare.filter((p) => p.length), true), TODAY).company, null);
    // The name of the file helps where the pages are silent.
    assert.equal(recognise(pages([['Notes on the call, in ₹'], ['More of it']]), TODAY, { file: 'factsheet-q2fy27' }).periodEnd, '2026-09-30');
  });
  it('knows a call on a single page, with the jobs beside the names', () => {
    const one = [['Example Pumps Limited', 'Earnings Conference Call, Q2 FY27, October 20, 2026', 'Asha Rao - Chief Executive Officer:', 'Our operating margin for the quarter was 14.0%.', 'Moderator: The first question is from the line of Karan Vora from Sample Capital.', 'Karan Vora: What is the outlook for margins?', 'Asha Rao: We will maintain margins between 13% and 15%.']];
    const { details, chunks } = read(one);
    assert.equal(details.type, 'TRANSCRIPT');
    assert.ok(chunks.some((c) => c.section === 'Asha Rao, Chief Executive Officer (management)' && c.text.includes('14.0%')));
    assert.ok(openingOf(details.type, chunks).points.some((p) => p.quote.includes('14.0%')));
  });
  it('names it in plain words', () => {
    assert.equal(titleFor({ type: 'TRANSCRIPT', company: 'Example Pumps Limited', periodEnd: '2026-09-30', date: null }), 'Example Pumps call transcript, period to 30 September 2026');
    assert.equal(titleFor({ type: 'OTHER', company: null, periodEnd: null, date: null }), null);
  });
});

describe('what is in it', () => {
  const open = (text: string[][], wide = false) => { const r = read(text, wide); return openingOf(r.details.type, r.chunks); };
  it('shows a few exact sentences of management with their pages, and nothing of the analysts', () => {
    const { points } = open(CALL);
    assert.ok(points.length >= 3 && points.length <= 5, String(points.length));
    const all = read(CALL).chunks;
    for (const p of points) assert.ok(all.some((c) => c.page === p.page && c.text.includes(p.quote)), p.quote);
    assert.ok(points.every((p) => p.who && !/Vora|Das|Moderator/.test(p.who)));
    assert.ok(points.some((p) => p.about === 'Margins' && p.quote.includes('14.2%')));
    assert.ok(points.some((p) => p.about === 'What they expect' && p.quote.includes('14% to 15%')));
  });
  it('leaves out orders to an AI', () => assert.ok(!JSON.stringify(open(TRAPPED)).includes('9,999')));
  it('reads slides and results too', () => {
    assert.ok(open(SLIDES, true).points.some((p) => p.quote === '• Operating margin of 14.2%' || p.quote === 'Operating margin of 14.2%'));
    assert.ok(open(RESULTS).points.some((p) => p.quote.startsWith('Net sales were ₹1,204 crore')));
  });
  it('shows nothing of a slide that cannot stand by itself', () => {
    for (const junk of ['Revenue (₹ million)7.8% QoQ 20.0% YoY 8.4% QoQ 30.3% YoY', '~1.8% on PAT in Q3 FY26 due to New Labour Codes', '*Illustrative workings, not guidance: based on market cap of ~₹83,276 Cr (Sept.', 'Net sales 1,204 1,131', '*Operating margin of 14.2%', 'This reflects a 7.8% increase, with an EBIT margin of 15.0%.']) assert.deepEqual(openingOf('PRESENTATION', [{ page: 1, section: null, text: junk }]).points, [], junk);
    for (const good of ['Revenue of ₹412 crore, up 9% on the year', 'EBIT margin: 15.0%', 'Order book of ₹640 crore', 'Farms 61% of revenue', '* Operating margin of 14.2%']) assert.equal(openingOf('PRESENTATION', [{ page: 1, section: null, text: good }]).points[0]?.quote, good, good);
  });
  it('offers questions the document can answer', () => {
    const { questions } = open(CALL);
    assert.ok(questions.includes('What did management say about margins?'));
    assert.ok(questions.includes('What did analysts ask about?'));
    assert.ok(!open(RESULTS).questions.some((q) => /analysts|bad loans/.test(q)));
  });
});
