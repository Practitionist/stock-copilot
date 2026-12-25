import assert from 'node:assert/strict';
import { it } from 'node:test';
import type { Fact } from '@/server/ai/validation/factsheet';
import { checkText } from '@/server/ai/validation/answer';
import { EXAMPLE } from './example';

it('the example on the page says what the checker says', () => {
  const facts: Fact[] = EXAMPLE.figures.map(({ year, value }) => ({
    id: `f${year}`, label: `${EXAMPLE.measure} FY${year}`, value, unit: 'percent', source: 'example', asOf: `${year}-03-31`, metricKeys: [EXAMPLE.metricKey],
    periodEnd: `${year}-03-31`, periodType: 'ANNUAL', company: { id: 'NSE:EXAMPLE', name: EXAMPLE.company, country: 'IN' },
  }));
  const evidence = { facts: new Map(facts.map((f) => [f.id, f])), passages: new Map(), subject: 'NSE:EXAMPLE' };
  for (const { text, problem } of EXAMPLE.sentences) {
    const kinds = checkText({ where: '', text, citationIds: facts.map((f) => f.id), requireCitation: true }, evidence).map((i) => i.kind);
    assert.deepEqual([...new Set(kinds)], problem ? [problem] : [], text);
  }
});
