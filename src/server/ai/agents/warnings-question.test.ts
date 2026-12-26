import assert from 'node:assert/strict';
import { it } from 'node:test';
import { asksForWarnings } from './warnings-question.ts';
it('knows a question for the warning check from one about what the report says', () => {
  for (const q of ['Any warnings in this report?', 'Are there red flags here?', 'What should I look at twice?', 'Is there anything to worry about in this report?', 'isme koi gadbad hai?', 'Any warnings in both reports?', 'What should I be careful about?', 'Are there any red flags in the annual report?']) assert.ok(asksForWarnings(q), q);
  for (const q of ['What are the main risks it names?', 'What does it say about the auditor?', 'What does a red flag mean?', 'Why did the auditor give a warning?', 'What was revenue?', 'What warning did the RBI issue to the company?', 'Any red flags about its loans?', 'Is there a warning from the auditor?', 'What warnings did SEBI give?', 'Any warning about fraud?']) assert.ok(!asksForWarnings(q), q);
});
