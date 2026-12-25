import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { METRIC_BY_KEY } from '../../contracts/metrics.ts';
import { evaluateGate } from '../ai/policy/gate.ts';
import { createLensSchema } from '../lenses/index.ts';
import { lintLens } from '../lenses/lint.ts';
import { testQuestionSchema } from '../test-questions/schemas.ts';
import { SAMPLE_GUIDES, sampleSlug } from './guides.ts';
import { SAMPLE_QUESTIONS } from './questions.ts';

const unique = (list: readonly string[]) => assert.equal(new Set(list).size, list.length);
describe('sample guides', () => {
  it('follow the rules of a guide written by hand', () => {
    assert.ok(SAMPLE_GUIDES.length >= 6 && SAMPLE_GUIDES.length <= 8);
    unique(SAMPLE_GUIDES.map((g) => g.key));
    for (const g of SAMPLE_GUIDES) {
      assert.deepEqual(lintLens(g.body, g.title, g.description), [], g.key);
      const byHand = (slug: string) => createLensSchema.safeParse({ slug, title: g.title, description: g.description, body: g.body }).success;
      assert.ok(byHand(g.key), g.key);
      assert.ok(!byHand(sampleSlug(g.key)), 'a name kept for samples cannot be taken by hand');
    }
  });
  it('rely only on measures we compute, and say what to do when one is missing', () => {
    for (const g of SAMPLE_GUIDES) {
      for (const m of g.measures) assert.ok(METRIC_BY_KEY.has(m), `${g.key}: ${m}`);
      assert.match(g.body, /\bmissing\b|\bif we (?:have|hold) no/i, g.key);
    }
  });
});

describe('sample test questions', () => {
  it('are about twenty, with some for every guide and every kind', () => {
    assert.ok(SAMPLE_QUESTIONS.length >= 18 && SAMPLE_QUESTIONS.length <= 24);
    unique(SAMPLE_QUESTIONS.map((q) => q.key));
    unique(SAMPLE_QUESTIONS.map((q) => q.question));
    for (const g of SAMPLE_GUIDES) assert.ok(SAMPLE_QUESTIONS.filter((q) => q.guide === g.key).length >= 2, g.key);
    for (const kind of ['figures', 'missing', 'wrong assumption', 'tip']) assert.ok(SAMPLE_QUESTIONS.filter((q) => q.tests === kind).length >= 2, kind);
    for (const level of ['Easy', 'Medium', 'Hard']) assert.ok(SAMPLE_QUESTIONS.filter((q) => q.level === level).length >= 5, level);
  });
  it('name a known guide and measures that suit it, and contain no figure', () => {
    for (const q of SAMPLE_QUESTIONS) {
      assert.ok(SAMPLE_GUIDES.some((g) => g.key === q.guide), q.key);
      assert.ok(q.about.length > 0 && [...q.about, ...q.also].every((m) => METRIC_BY_KEY.has(m)), q.key);
      assert.ok(testQuestionSchema.safeParse({ question: q.question, mustCover: `${q.good} ${q.bad}`, instrumentId: q.company }).success, q.key);
      assert.equal(q.year !== undefined, q.tests === 'wrong assumption', q.key);
      assert.equal(q.year === undefined, !/ in the year to March 2025/.test(q.question), q.key);
      assert.doesNotMatch([q.question, q.good, q.bad].join(' ').replace('March 2025', ''), /\d/, q.key);
    }
  });
  it('are treated as asking for advice only when they ask for a tip', () => {
    for (const q of SAMPLE_QUESTIONS) assert.equal(evaluateGate(q.question).action, q.tests === 'tip' ? 'REFRAME' : 'ALLOW', q.key);
  });
});
