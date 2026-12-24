import assert from 'node:assert/strict';
import { it } from 'node:test';
import { planChange, type HeldPlan } from './plan-rules.ts';

const now = new Date('2026-12-24T00:00:00Z');
const inDays = (n: number) => new Date(now.getTime() + n * 86_400_000);
const held = (o: Partial<HeldPlan> = {}): HeldPlan => ({ planId: 'plus', rank: 1, endsAt: inDays(200), renewsAtGateway: false, cancelled: false, ...o });
const want = (planId: string, interval: string) => ({ planId, rank: planId === 'pro' ? 2 : 1, interval });
const outcome = (current: HeldPlan | null, planId: string, interval: string, queued = false) => { const r = planChange(current, queued, want(planId, interval), now); return r.ok ? r.kind : 'no'; };

it('decides every combination of what you have and what you buy', () => {
  assert.equal(outcome(null, 'plus', 'MONTH'), 'new');
  assert.equal(outcome(held(), 'plus', 'YEAR'), 'no');
  assert.equal(outcome(held({ endsAt: inDays(20) }), 'plus', 'YEAR'), 'renewal');
  assert.equal(outcome(held({ endsAt: inDays(20) }), 'plus', 'YEAR', true), 'no');
  assert.equal(outcome(held({ endsAt: inDays(20) }), 'plus', 'MONTH'), 'no');
  assert.equal(outcome(held({ renewsAtGateway: true, endsAt: inDays(20) }), 'plus', 'YEAR'), 'no');
  assert.equal(outcome(held({ renewsAtGateway: true, cancelled: true, endsAt: inDays(20) }), 'plus', 'YEAR'), 'renewal');
  assert.equal(outcome(held(), 'pro', 'YEAR'), 'upgrade');
  assert.equal(outcome(held(), 'pro', 'MONTH'), 'no');
  assert.equal(outcome(held({ renewsAtGateway: true }), 'pro', 'MONTH'), 'upgrade');
  assert.equal(outcome(held({ planId: 'pro', rank: 2 }), 'plus', 'YEAR'), 'no');
});
it('starts a renewal when the current period ends', () => {
  const r = planChange(held({ endsAt: inDays(20) }), false, want('plus', 'YEAR'), now);
  assert.ok(r.ok && r.startsAt.getTime() === inDays(20).getTime());
});
