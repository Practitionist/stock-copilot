import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { closeDb } from './auth.support.ts';
import { ask, investor, question, seedInstruments } from './ai.support.ts';
import { POST as start } from '@/app/(public)/start/route';
import { answerOnBoard } from '@/features/landing/answer';
import { getBoardOfConversation } from '@/server/boards';
import { db } from '@/server/db';

const VALUES = { '2025-03-31': 23.1, '2026-03-31': 21.4 };
before(async () => {
  await seedInstruments();
  await db.metricValue.deleteMany({ where: { instrumentId: 'NSE:EXAMPLE', key: 'roce' } });
  await db.metricValue.createMany({ data: Object.entries(VALUES).map(([end, value]) => ({ instrumentId: 'NSE:EXAMPLE', key: 'roce', value, status: 'OK' as const, periodType: 'ANNUAL' as const, periodEnd: new Date(end), formulaVersion: 't@1', isLatest: end === '2026-03-31', inputs: { licence: 'TEST', source: 'test-fixture', sourceUrl: null, asOf: end, currency: 'INR' } })) });
});
after(closeDb);
const ASKED = 'How has the ROCE of Example Industries changed?';

it('the front page shows the board a signed-in person gets for the same question', async () => {
  const p = await investor();
  const r = await ask(p.id, question({ question: ASKED, instrumentIds: [] }), { configured: false });
  const [theirs, made] = await Promise.all([getBoardOfConversation(p.id, r.conversationId), answerOnBoard(ASKED)]);
  const { message } = r;
  assert.ok(theirs && made && message?.type === 'answer');
  const { board, changes } = made.answer;
  assert.deepEqual(board.blocks.map(({ type, heading, data }) => ({ type, heading, data })), theirs.blocks.map(({ type, heading, data }) => ({ type, heading, data })));
  assert.deepEqual(changes, message.board!.changes.filter((c) => !c.startsWith('Named the board')));
});
it('its figures are the stored ones', async () => {
  const chart = (await answerOnBoard(ASKED))!.answer.board.blocks.find((b) => b.type === 'chart');
  assert.deepEqual(chart?.data?.series[0].values.filter((v) => v !== null), Object.values(VALUES));
});
it('it writes nothing, and says nothing when a question makes no board', async () => {
  const count = async () => [await db.board.count(), await db.aiRun.count(), await db.usageEntry.count()];
  const before = await count();
  assert.equal(await answerOnBoard('hello there'), null);
  await answerOnBoard(ASKED);
  assert.deepEqual(await count(), before);
});

describe('a question typed before signing in', () => {
  const send = (origin: string | null, q = 'How much debt does Wipro have?') => start(new Request('http://localhost:3000/start', { method: 'POST', headers: { host: 'localhost:3000', ...(origin === null ? {} : { origin }), 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ q }) }));
  it('waits in a cookie that no script and no address holds', async () => {
    const r = await send('http://localhost:3000');
    assert.deepEqual([r.status, r.headers.get('location')], [303, '/signup']);
    assert.match(r.headers.get('set-cookie')!, /^waiting-question=How%20much%20debt%20does%20Wipro%20have%3F; Path=\/; .*Max-Age=3600; HttpOnly; SameSite=lax$/i);
  });
  it('is not taken from another site, nor when it is empty', async () => {
    for (const r of [await send('https://evil.example'), await send('null'), await send('http://localhost:3000', '  ')]) assert.deepEqual([r.status, r.headers.get('set-cookie')], [303, null]);
  });
});
