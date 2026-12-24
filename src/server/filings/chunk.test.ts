import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { chunkBlocks, markSections, TARGET_TOKENS, type Block } from './chunk.ts';
import { htmlToBlocks } from './html.ts';
import { fuseRanks } from './rank.ts';

const text = (t: string): Block => ({ kind: 'text', text: t });
const sentence = 'The company sells many products in several countries around the world today. ';

describe('html', () => {
  it('drops scripts, hidden XBRL and styles, and joins split currency cells', () => {
    const blocks = htmlToBlocks('<html><head><title>t</title></head><body><script>steal()</script><ix:header><p>hidden</p></ix:header><div style="display:none">secret</div><p>Hello&nbsp;<b>world</b></p><table><tr><td>Net sales</td><td>$</td><td>478,834</td><td>(321</td><td>)</td><td>12</td><td>%</td></tr></table></body></html>');
    assert.deepEqual(blocks.map((b) => b.text), ['Hello world', 'Net sales | $478,834 | (321) | 12%']);
    assert.equal(blocks[1].kind, 'row');
  });
  it('removes characters Postgres refuses', () => assert.equal(htmlToBlocks('<p>a\u0000b\u200Bc</p>')[0].text, 'abc'));
});

describe('sections', () => {
  it('follows item headings, ignores the contents page and mentions inside sentences', () => {
    const sections = markSections([text('Item 1A. Risk Factors 9-31'), text('PART I'), text('Item 1A. Risk Factors'), text('We face risks.'), text('Item 7 of this report has more.'), text('PART II'), text('Item 1. Legal Proceedings'), text('None.')]).map((b) => b.section);
    assert.deepEqual(sections, [undefined, undefined, 'Part I, Item 1A. Risk Factors', 'Part I, Item 1A. Risk Factors', 'Part I, Item 1A. Risk Factors', 'Part I, Item 1A. Risk Factors', 'Part II, Item 1. Legal Proceedings', 'Part II, Item 1. Legal Proceedings']);
  });
  it('gives repeated bare page headings the real title', () => {
    const blocks = markSections([text('PART I'), text('Item 1A'), text('ITEM 1A. RISK FACTORS'), text('x'), text('Item 1A'), text('A competitor may win.')]);
    assert.ok(blocks.slice(1).every((b) => b.section === 'Part I, Item 1A. RISK FACTORS'));
  });
});

describe('passages', () => {
  it('stays near the target size, overlaps a little, and never crosses a section or page', () => {
    const blocks: Block[] = [...Array.from({ length: 80 }, () => ({ ...text(sentence.repeat(3).trim()), section: 'A', page: 1 })), { ...text('Other'), section: 'B', page: 1 }, { ...text('Next page'), section: 'B', page: 2 }];
    const chunks = chunkBlocks(blocks);
    assert.ok(chunks.every((c) => c.tokenCount <= TARGET_TOKENS + 100));
    assert.ok(chunks[1].text.startsWith(sentence.trim()));
    assert.deepEqual(chunks.slice(-2).map((c) => [c.section, c.page, c.text]), [['B', 1, 'Other'], ['B', 2, 'Next page']]);
    assert.deepEqual(chunks.map((c) => c.ordinal), chunks.map((_, i) => i));
  });
  it('never splits a table row and repeats the table heading', () => {
    const rows: Block[] = [{ kind: 'row', table: 1, text: 'In millions | 2026 | 2025' }, ...Array.from({ length: 300 }, (_, i): Block => ({ kind: 'row', table: 1, text: `Line item number ${i} | ${i * 1000} | ${i * 900}` })), { kind: 'row', table: 1, text: `Huge | ${'9'.repeat(5000)}` }];
    const chunks = chunkBlocks(rows);
    const allowed = new Set(rows.map((r) => r.text));
    assert.ok(chunks.length > 2);
    assert.ok(chunks.flatMap((c) => c.text.split('\n')).every((line) => allowed.has(line)));
    assert.ok(chunks.every((c) => c.text.startsWith('In millions | 2026 | 2025')));
    for (const r of rows) assert.ok(chunks.some((c) => c.text.split('\n').includes(r.text)));
  });
  it('splits one very long paragraph without losing words', () => {
    const long = Array.from({ length: 3000 }, (_, i) => `word${i}`).join(' ');
    const all = chunkBlocks([text(long)]).map((c) => c.text).join(' ');
    for (let i = 0; i < 3000; i += 1) assert.ok(all.includes(`word${i}`));
  });
});

describe('rank fusion', () => it('prefers a passage found both ways', () => assert.equal(fuseRanks([['a', 'b', 'c'], ['d', 'b', 'e']])[0].id, 'b')));
