import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Passage } from '../../../contracts/services.ts';
import { PASSAGES } from '../testing/fixtures.ts';
import { diffFilings, splitSentences } from './filing-diff.ts';

const of = (id: string) => PASSAGES.filter((p) => p.filing.id === id);
const chunk = (section: string, text: string, n = 0): Passage => ({ ...PASSAGES[0], chunkId: `${section}-${n}`, section, text });

describe('filing diff', () => {
  it('finds added, removed and changed sentences in matching sections', () => {
    const d = diffFilings(of('ar25'), of('ar26'));
    const risk = d.sections.find((s) => s.section === 'Risk factors')!;
    assert.equal(risk.status, 'MATCHED');
    assert.equal(risk.changed.length, 1);
    assert.match(risk.changed[0].before.text, /22%/);
    assert.match(risk.changed[0].after.text, /34%/);
    assert.equal(risk.unchanged, 2);
    assert.ok(d.sections.find((s) => s.section.startsWith('Auditor'))!.added.some((a) => a.text.includes('resigned')));
    assert.equal(d.sections.find((s) => s.section === 'Other information')!.status, 'ADDED');
  });
  it('is empty for identical documents and mirrors when reversed', () => {
    const same = diffFilings(of('ar26'), of('ar26'));
    assert.deepEqual([same.totals.added, same.totals.removed, same.totals.changed], [0, 0, 0]);
    const [ab, ba] = [diffFilings(of('ar25'), of('ar26')), diffFilings(of('ar26'), of('ar25'))];
    assert.equal(ab.totals.added, ba.totals.removed);
    assert.equal(ab.totals.changed, ba.totals.changed);
  });
  it('matches headings that are numbered or worded a little differently', () => {
    const d = diffFilings([chunk('Item 1A. Risk Factors', 'Copper prices remain a key input risk.')], [chunk('ITEM 1A - RISK FACTORS', 'Copper prices remain a key input risk.')]);
    assert.equal(d.sections.length, 1);
    assert.equal(d.totals.unchanged, 1);
  });
  it('ignores the text that overlapping chunks repeat', () => {
    const s = 'Copper prices remain a key input risk.';
    assert.equal(diffFilings([chunk('A', s)], [chunk('A', s, 1), chunk('A', s, 2)]).totals.added, 0);
  });
  it('does not split on abbreviations or decimals', () => assert.deepEqual(splitSentences('Profit of Example Ltd. rose to Rs. 12.5 crore this year. Costs were flat for the whole year.'), ['Profit of Example Ltd. rose to Rs. 12.5 crore this year.', 'Costs were flat for the whole year.']));
});
