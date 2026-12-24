import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { call, closeDb } from './auth.support.ts';
import { investor, seedInstruments } from './ai.support.ts';
import { listNotifications, markRead, notify, type NotificationInput } from '@/server/notifications';
import * as listRoute from '@/app/api/notifications/route';
import * as itemRoute from '@/app/api/notifications/[id]/route';

before(seedInstruments);
after(closeDb);
const item = (userId: string, n: number): NotificationInput => ({ userId, type: 'NEW_FILING', title: `Filing ${n}`, body: 'A new filing', href: '/companies/NSE/EXAMPLE', dedupeKey: `f${n}` });

describe('notifications', () => {
  it('stores each event once, pages, and counts unread', async () => {
    const p = await investor();
    assert.equal(await notify([1, 2, 3].map((n) => item(p.id, n))), 3);
    assert.equal(await notify([item(p.id, 1)]), 0);
    const first = await listNotifications(p.id, { limit: 2 });
    const second = await listNotifications(p.id, { limit: 2, before: first.nextCursor! });
    assert.equal(first.items.length + second.items.length, 3);
    assert.equal(second.nextCursor, null);
    assert.equal((await markRead(p.id, first.items[0].id)).unread, 2);
    assert.equal((await markRead(p.id, null)).unread, 0);
  });
  it('refuses links that leave the app', async () => { const p = await investor(); for (const href of ['https://evil.example', '//evil.example', 'javascript:alert(1)']) await assert.rejects(notify([{ ...item(p.id, 9), href }])); });
  it('keeps people apart', async () => {
    const [a, b] = [await investor(), await investor()];
    await notify([item(a.id, 1)]);
    const { items } = await listNotifications(a.id);
    assert.equal((await call(itemRoute.PATCH, b.browser.request('/x', 'PATCH'), { id: items[0].id })).status, 404);
    assert.deepEqual((await call(listRoute.GET, b.browser.request('/api/notifications'))).body.items, []);
    await assert.rejects(listNotifications(b.id, { before: items[0].id }).then((r) => { if (r.items.length === 0) throw new Error('empty'); }));
  });
});
