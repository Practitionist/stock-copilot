import assert from 'node:assert/strict';
import { it } from 'node:test';
import { asksWhatFollowed } from './said-question.ts';
it('knows a question about what followed from one about what was said', () => {
  for (const q of ['Did they meet last year’s growth guidance?', 'What did they say would happen, and what followed?', 'Have they delivered on their margin target?', 'Said vs delivered on margins', 'Did Wipro do what it said?', 'How did revenue turn out against their guidance?', 'Was growth within the guidance?']) assert.ok(asksWhatFollowed(q), q);
  for (const q of ['What did they say about margins?', 'What is the guidance for next quarter?', 'What did analysts ask about?', 'How has their tone on margins changed?', 'What happened to net income?', 'Why did margins fall?']) assert.ok(!asksWhatFollowed(q), q);
});
