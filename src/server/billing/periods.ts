/** Pure date rules for allowances. */
export interface Window { start: Date; end: Date }
const IST_OFFSET_MS = 330 * 60_000;

/** Same day `n` months later, clamped to the month's length (31 Jan + 1 month = 28 or 29 Feb). */
export function addMonths(date: Date, n: number): Date {
  const out = new Date(date);
  out.setUTCDate(1);
  out.setUTCMonth(out.getUTCMonth() + n);
  const last = new Date(Date.UTC(out.getUTCFullYear(), out.getUTCMonth() + 1, 0)).getUTCDate();
  out.setUTCDate(Math.min(date.getUTCDate(), last));
  return out;
}

/** Free allowances follow the calendar month in India. */
export function calendarMonth(now: Date): Window & { key: string } {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  const [y, m] = [ist.getUTCFullYear(), ist.getUTCMonth()];
  return { key: `${y}-${String(m + 1).padStart(2, '0')}`, start: new Date(Date.UTC(y, m, 1) - IST_OFFSET_MS), end: new Date(Date.UTC(y, m + 1, 1) - IST_OFFSET_MS) };
}

/** Paid allowances run month by month from the day the paid period began, and never past its end. */
export function paidMonth(period: Window, now: Date): Window | null {
  if (now < period.start || now >= period.end) return null;
  let n = 0;
  while (addMonths(period.start, n + 1) <= now) n += 1;
  const end = addMonths(period.start, n + 1);
  return { start: addMonths(period.start, n), end: end < period.end ? end : period.end };
}
