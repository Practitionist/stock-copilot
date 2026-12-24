import { ASSUMPTIONS, type Assumptions, type ScenarioAssumption, type ScenarioMeasure } from '../../../contracts/scenario.ts';
import { formatNumber } from '../../../lib/format.ts';
import { parseTyped } from '../../../lib/typed-number.ts';

export type Box = { own: number | null; error: null } | { own: null; error: string };
/** The person's own figure, or null when the box says what the accounts say. */
export function readBox(a: ScenarioAssumption, typed: string): Box {
  if (!typed.trim()) return { own: null, error: null };
  const n = parseTyped(typed.replace(/%\s*$/, ''));
  if (n === null) return { own: null, error: 'Enter a number, for example 12.5.' };
  if (n < a.min || n > a.max) return { own: null, error: `Enter a number from ${formatNumber(a.min)} to ${formatNumber(a.max)}.` };
  return { own: n === a.now.value ? null : n, error: null };
}
/** Puts one box into the request: a figure of the person's own, or nothing when it is as now. */
export function withBox(assumptions: Assumptions, key: string, own: number | null): Assumptions {
  const next: Record<string, number | undefined> = { ...assumptions, [key]: own ?? undefined };
  if (own === null) delete next[key];
  return next;
}

/** Amounts with something to draw ahead. One that needs a figure nobody has given is in the table, with its reason. */
export const drawable = (measures: readonly ScenarioMeasure[]): ScenarioMeasure[] => { const all = measures.filter((m) => m.unit === 'currency'); const some = all.filter((m) => [...m.now, ...m.yours].some((v) => v !== null)); return some.length ? some : all.slice(0, 1); };

/** The measure that shows what was changed: spending does not move profit, so it opens on cash. */
export function firstMeasure(measures: readonly ScenarioMeasure[]): ScenarioMeasure {
  const amounts = drawable(measures);
  const moved = (key: ScenarioMeasure['key']) => amounts.find((m) => m.key === key && m.yours.some((v, i) => v !== null && v !== m.now[i]));
  return moved('operatingProfit') ?? moved('revenue') ?? moved('netProfit') ?? moved('freeCashFlow') ?? amounts[0];
}

/** "Revenue grows 12% a year, operating margin 18%, for 3 years": the whole scenario in a line. */
export function sentence(assumptions: Assumptions, years: number): string {
  const span = `for ${years} ${years === 1 ? 'year' : 'years'}`;
  const growth = (what: string, verb: [string, string], v: number) => (v === 0 ? `${what} ${verb[0].endsWith('s') ? 'stays' : 'stay'} level` : `${what} ${verb[v < 0 ? 1 : 0]} ${formatNumber(Math.abs(v))}% a year`);
  const parts = ASSUMPTIONS.flatMap((d) => {
    const v = assumptions[d.key];
    if (v === undefined) return [];
    return [d.key === 'revenueGrowth' ? growth('revenue', ['grows', 'falls'], v) : d.key === 'loanGrowth' ? growth('loans', ['grow', 'fall'], v) : `${d.label.toLowerCase()} ${formatNumber(v)}%`];
  });
  const text = parts.length ? `${parts.join(', ')}, ${span}` : `nothing changed yet, so it carries on as now ${span}`;
  return `${text[0].toUpperCase()}${text.slice(1)}`;
}
