/** Pure. The same rules run at checkout and again, with the account locked, when the money arrives. */
export const RENEW_EARLY_MS = 30 * 86_400_000;
export interface HeldPlan { planId: string; rank: number; endsAt: Date; /** Monthly plans renew through the gateway; yearly ones are single payments. */ renewsAtGateway: boolean; cancelled: boolean }
export interface WantedPlan { planId: string; rank: number; interval: string }
export type PlanChange = { ok: true; kind: 'new' | 'renewal' | 'upgrade'; startsAt: Date } | { ok: false; message: string };

const no = (message: string): PlanChange => ({ ok: false, message });
const day = (d: Date) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(d);

export function planChange(current: HeldPlan | null, alreadyQueued: boolean, wanted: WantedPlan, now: Date): PlanChange {
  // At most one paid period may wait in line: advance fees are capped at a year.
  if (alreadyQueued) return no('You have already renewed for the next period. Contact us if you want to change it.');
  if (!current) return { ok: true, kind: 'new', startsAt: now };
  if (current.planId === wanted.planId) {
    if (current.renewsAtGateway && !current.cancelled) return no('You already have this plan. It renews by itself.');
    // A gateway subscription starts today, so it would overwrite days already paid for.
    if (wanted.interval === 'MONTH') return no(`Your ${current.renewsAtGateway ? '' : 'yearly '}plan is paid until ${day(current.endsAt)}. You can start monthly billing after that.`);
    if (current.endsAt.getTime() - now.getTime() >= RENEW_EARLY_MS) return no('You already have this plan. You can renew it in the last 30 days.');
    return { ok: true, kind: 'renewal', startsAt: current.endsAt > now ? current.endsAt : now };
  }
  if (wanted.rank < current.rank) return no('You can move to a smaller plan when your current one ends. Cancel it first to stop it renewing.');
  if (wanted.interval === 'MONTH' && !current.renewsAtGateway) return no('You have paid for a year. Choose the yearly price to move up now: the unused part of your yearly plan comes off it.');
  return { ok: true, kind: 'upgrade', startsAt: now };
}
