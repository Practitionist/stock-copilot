import { formatDate, formatPeriod } from './format.ts';
import { sourceLabel } from './source-label.ts';

/** A figure or a line, and the last day its newest period covers. */
export interface Dated { name: string; end: string }

const month = (end: string) => end.slice(0, 7);
const newestOf = (ends: readonly string[]): string | null => [...ends].sort().at(-1) ?? null;
const sentence = (names: readonly string[]) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]!);
/** More names than this in one line are not read. */
const MOST_NAMES = 4;

/** Whether the figures of a group end at different times, so that no single date is true for all of them. */
export const endsDiffer = (ends: readonly string[]): boolean => new Set(ends.map(month)).size > 1;

/** What to write beside a figure that is older than the newest of its group: "Mar 2025". Null when it is not. */
export function olderEnd(end: string | null | undefined, group: readonly string[]): string | null {
  const newest = newestOf(group);
  return end && newest && month(end) !== month(newest) ? formatPeriod(end) : null;
}

/**
 * The one line that dates a group of figures, true for each of them. Every place that states a date for more than one
 * figure uses it. `marked`: older figures carry their own date where they stand, as `olderEnd` gives it.
 */
export function endsInWords(items: readonly Dated[], { marked = false }: { marked?: boolean } = {}): string | null {
  const newest = newestOf(items.map((i) => i.end));
  if (!newest) return null;
  const all = Map.groupBy(items, (i) => month(i.end));
  // Two companies may close their books on different days of one month.
  const day = (end: string, mine: readonly Dated[]) => (mine.every((i) => i.end.slice(0, 10) === end.slice(0, 10)) ? formatDate(end) : formatPeriod(end));
  if (all.size === 1) return `Figures to ${day(newest, items)}`;
  if (marked) return `Figures to ${day(newest, all.get(month(newest))!)}, except where an older date is shown`;
  const groups = [...all].sort(([a], [b]) => b.localeCompare(a)).map(([, mine]) => ({ names: [...new Set(mine.map((i) => i.name))], end: formatPeriod(mine[0]!.end) }));
  const named = groups.every((g) => g.names.length <= MOST_NAMES);
  return named ? `Latest figures: ${groups.map((g) => `${sentence(g.names)} to ${g.end}`).join('; ')}` : `Latest figures end in ${sentence(groups.map((g) => g.end).reverse())}, depending on the line`;
}

export interface Report { label: string; url: string | null }
/** The different reports behind a group of figures, each once. The page is named when all its figures stand on one. */
export function reportsOf(from: readonly { source: string | null; url?: string | null }[]): Report[] {
  const known = from.flatMap((f) => { const label = sourceLabel(f.source); return label ? [{ label, report: label.replace(/, pages? [\d, and-]+$/, ''), url: f.url ?? null }] : []; });
  return [...Map.groupBy(known, (f) => f.report)].map(([report, all]) => ({ label: all.every((f) => f.label === all[0]!.label) ? all[0]!.label : report, url: all[0]!.url }));
}
