import type { FinancePeriod } from '../../contracts/services.ts';
import { unitScaleJump } from './scale.ts';

const DAY = 86_400_000;
const YEAR_DAYS = 365.25;
/** 52/53-week years move the closing date by up to a week; ten days covers that and nothing larger. */
export const DATE_TOLERANCE_DAYS = 10;
/** Consolidated figures are kept until standalone ones are more than one reporting cycle newer. */
const MAX_CONSOLIDATED_LAG_DAYS = { ANNUAL: 375, QUARTER: 100 } as const;

export const toTime = (date: string): number => Date.parse(`${date.slice(0, 10)}T00:00:00Z`);
export const toDate = (time: number): string => new Date(time).toISOString().slice(0, 10);
export const daysBetween = (from: number, to: number): number => (to - from) / DAY;

/** Calendar shift that stays inside the target month (31 May minus 3 months = 28 or 29 February). */
export function shiftMonths(time: number, months: number): number {
  const d = new Date(time);
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months + 1, 0)).getUTCDate();
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, Math.min(d.getUTCDate(), lastDay));
}

export interface Entry {
  period: FinancePeriod;
  time: number;
  /** Periods with different numbers are not comparable: the currency or the unit scale changed between them. */
  segment: number;
  /** False when an annual statement does not cover about 12 months because the fiscal year moved. */
  regularLength: boolean;
}
export interface Series { periodType: 'ANNUAL' | 'QUARTER'; entries: Entry[] }

function chooseBasis(periods: readonly FinancePeriod[], periodType: Series['periodType']): FinancePeriod['basis'] {
  const newest = (basis: FinancePeriod['basis']) =>
    Math.max(...periods.filter((p) => p.basis === basis).map((p) => toTime(p.periodEnd)), -Infinity);
  const consolidated = newest('CONSOLIDATED');
  if (consolidated === -Infinity) return 'STANDALONE';
  return daysBetween(consolidated, newest('STANDALONE')) > MAX_CONSOLIDATED_LAG_DAYS[periodType] ? 'STANDALONE' : 'CONSOLIDATED';
}

function isRegular(previous: number | undefined, current: number): boolean {
  if (previous === undefined) return true;
  const gap = daysBetween(previous, current);
  const years = Math.max(1, Math.round(gap / YEAR_DAYS)); // whole missing years are a gap, not an odd-length year
  return Math.abs(gap - years * YEAR_DAYS) <= DATE_TOLERANCE_DAYS;
}

/** One basis only, oldest first, one entry per date. When a date appears twice, the version supplied last wins. */
export function buildSeries(all: readonly FinancePeriod[], periodType: Series['periodType']): Series {
  const dated = all.filter((p) => p.periodType === periodType && Number.isFinite(toTime(p.periodEnd)));
  const basis = chooseBasis(dated, periodType);
  const byDate = new Map<number, FinancePeriod>();
  for (const p of dated) if (p.basis === basis) byDate.set(toTime(p.periodEnd), p);

  const entries: Entry[] = [];
  for (const [time, period] of [...byDate].sort((a, b) => a[0] - b[0])) {
    const previous = entries.at(-1);
    const broken = previous !== undefined
      && (previous.period.currency !== period.currency || unitScaleJump(previous.period.items, period.items) !== null);
    entries.push({
      period, time,
      segment: (previous?.segment ?? 0) + (broken ? 1 : 0),
      regularLength: periodType === 'QUARTER' || isRegular(previous?.time, time),
    });
  }
  return { periodType, entries };
}

/** The entry closest to `time`, or null when none is within the date tolerance. */
export function findNear(series: Series, time: number): Entry | null {
  let best: Entry | null = null;
  for (const e of series.entries) {
    const distance = Math.abs(daysBetween(e.time, time));
    if (distance <= DATE_TOLERANCE_DAYS && (best === null || distance < Math.abs(daysBetween(best.time, time)))) best = e;
  }
  return best;
}
