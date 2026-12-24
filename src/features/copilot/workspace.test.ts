import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { actionsFor, compareStart, replaceToken, tokenAt } from './composer-tokens.ts';
import { readSplit, SPLIT, splitForKey, writeSplit } from './split.ts';

const at = (text: string) => { const t = tokenAt(text, text.length); return t && [t.kind, t.query]; };

describe('typing @ and /', () => {
  it('reads a company at the cursor, with a second word', () => {
    assert.deepEqual(at('@'), ['company', '']);
    assert.deepEqual(at('margins of @wip'), ['company', 'wip']);
    assert.deepEqual(at('compare @Dr. Red'), ['company', 'Dr. Red']);
    assert.deepEqual(at('@M&M'), ['company', 'M&M']);
  });
  it('leaves e-mail addresses and finished words alone', () => {
    assert.equal(at('write to me@example.com'), null);
    assert.equal(at('@Infosys and its margins'), null);
    assert.equal(at('plain words'), null);
  });
  it('reads an action only at the very start', () => {
    assert.deepEqual(at('/'), ['action', '']);
    assert.deepEqual(at('/Und'), ['action', 'und']);
    assert.equal(at('profit / sales'), null);
    assert.equal(at('/undo now'), null);
  });
  it('reads what is before the cursor, not what follows', () => {
    assert.deepEqual(tokenAt('@inf margins', 4), { kind: 'company', query: 'inf', from: 0, to: 4 });
  });
  it('puts the name in its place and leaves one space', () => {
    assert.deepEqual(replaceToken('margins of @wip over time', { from: 11, to: 15 }, 'Wipro'), { text: 'margins of Wipro over time', caret: 17 });
    assert.deepEqual(replaceToken('/com', { from: 0, to: 4 }, 'Compare with @'), { text: 'Compare with @', caret: 14 });
    assert.deepEqual(replaceToken('/undo', { from: 0, to: 5 }, ''), { text: '', caret: 0 });
  });
  it('offers only actions that work now', () => {
    assert.deepEqual(actionsFor('', { report: true, undo: true }).map((a) => a.id), ['compare', 'screen', 'report', 'undo']);
    assert.deepEqual(actionsFor('', { report: false, undo: false }).map((a) => a.id), ['compare', 'screen']);
    assert.deepEqual(actionsFor('un', { report: true, undo: true }).map((a) => a.id), ['undo']);
  });
  it('starts a comparison with what is there', () => {
    assert.equal(compareStart(true, ['Infosys']), 'Compare with @');
    assert.equal(compareStart(false, ['Infosys']), 'Compare Infosys with @');
    assert.equal(compareStart(false, []), 'Compare @');
  });
});

describe('sharing the window', () => {
  it('remembers the width and what was hidden', () => {
    for (const s of [{ chat: 40, hidden: null }, { chat: 27.5, hidden: 'chat' as const }]) assert.deepEqual(readSplit(writeSplit(s)), s);
  });
  it('ignores a cookie that makes no sense and keeps both sides usable', () => {
    assert.deepEqual(readSplit('<script>'), { chat: SPLIT.start, hidden: null });
    assert.deepEqual(readSplit(undefined), { chat: SPLIT.start, hidden: null });
    assert.equal(readSplit('99').chat, SPLIT.most);
    assert.equal(readSplit('5').chat, SPLIT.least);
  });
  it('moves by keys', () => {
    assert.equal(splitForKey('ArrowRight', 30), 32);
    assert.equal(splitForKey('ArrowLeft', SPLIT.least), SPLIT.least);
    assert.equal(splitForKey('End', 30), SPLIT.most);
    assert.equal(splitForKey('a', 30), null);
  });
});
