import { mergersOf } from '../market/providers/sec/india.ts';
import type { MetricPoint } from '../../contracts/company.ts';
import { list, lower } from '../../lib/board/rules.ts';
import { formatByUnit } from '../../lib/format.ts';
import type { Entry } from './line-up.ts';

export type Shown = { name: string; label: string; key: string; points: readonly MetricPoint[] };
const names = (some: readonly Shown[]) => list([...new Set(some.map((s) => s.name))]);

/** True of every ratio in the document, so it is said without naming one, and then only once. */
const SAME_FOR_ALL = /\bits ratios\b/;
/** How each measure is worked out, said once where the companies agree and by name where one does not. */
export function measured(same: readonly Shown[]): string[] {
  const [{ label }] = same, ways = new Map<string, string[]>();
  for (const s of same) for (const how of new Set(s.points.flatMap((p) => p.stated?.measuredBy ?? []))) ways.set(how, [...(ways.get(how) ?? []), s.name]);
  const all = [...ways].sort((a, b) => b[1].length - a[1].length), [first] = all;
  const usual = first && (first[1].length > 1 || same.length === 1) ? first : null;
  const also = same.flatMap((s) => { const p = s.points.find((x) => x.stated?.also != null); return p ? [`${s.name} ${formatByUnit(p.stated!.also!, 'finePercent')}${p.stated!.alsoPage ? ` (page ${p.stated!.alsoPage} of the same report)` : ''}`] : []; });
  return [
    ...(usual ? [`${label} here is ${usual[0]}.`] : []),
    ...all.filter((w) => w !== usual).map(([how, who]) => `${list(who)}${SAME_FOR_ALL.test(how) ? '' : `, ${lower(label)}`}: ${how}.`),
    ...(also.length ? [`${also.length > 1 ? 'Some banks also quote' : 'The bank also quotes'} a ${lower(label)} that is measured another way, so it is not used here: ${list(also)}.`] : []),
  ];
}

/** What a reader has to know about figures we did not work out ourselves. `ends`: only the periods that are shown. Without it, the newest full year of each. */
export function statedNotes(entries: readonly Pick<Entry, 'company' | 'series'>[], ends?: ReadonlySet<string>): string[] {
  const shown = entries.map((e): Shown => ({ name: e.company.short, label: e.series.definition.label, key: e.series.definition.key, points: ends ? e.series.history.filter((p) => p.value !== null && ends.has(p.periodEnd.slice(0, 10))) : e.series.latest?.value != null ? [e.series.latest] : [] })).filter((s) => s.points.length);
  const basis = (s: Shown) => s.points.find((p) => p.stated)?.stated?.basis ?? null;
  // Beside figures from the accounts of the whole group, a rule for the ratios must not read as one for all of them.
  const stated = new Set(shown.filter(basis).map((s) => s.key)), partly = shown.some((s) => !stated.has(s.key));
  const about = (text: string) => (partly ? `${list([...new Set(shown.filter((s) => basis(s) === text).map((s) => s.label))])}: ${lower(text)}` : text);
  return [...new Set([...Map.groupBy(shown, (s) => s.key).values()].flatMap((same) => {
    const own = same.filter(basis), others = same.filter((s) => !basis(s));
    if (!own.length) return [];
    const bases = Map.groupBy(own, (s) => basis(s)!);
    // Two rulebooks beside each other for one measure are said by name, because the figures look alike.
    const mixed = bases.size > 1 || others.length > 0;
    return [...[...bases].map(([text, who]) => (mixed ? `${names(who)}: ${text[0].toLowerCase()}${text.slice(1)}` : about(text))), ...(others.length ? [`${names(others)}: worked out by us from its accounts, so it is not fully like the others.`] : []), ...measured(own)];
  }))];
}

/** From how many printed figures on a figure we worked out ourselves is the odd one out. */
const MOST_PRINT = 3;
/** Why the figure of one company cannot be put in order with the rest, or null. `all`: the figures of that measure, one for each company. */
export function unlikeOthers(p: MetricPoint | undefined, all: readonly (MetricPoint | undefined)[]): string | null {
  if (!p || p.value === null) return null;
  return p.stated ? p.stated.unlike ?? null : all.filter((x) => x?.stated && x.value !== null).length >= MOST_PRINT ? OURS : null;
}
export const OURS = 'we worked it out from its accounts, and the others print it themselves';

/** A ratio before a merger and one after it are of two different companies in all but name. Said beside a change that runs across the day. */
export const mergedBetween = (id: string, name: string, from: string, to: string): string[] => mergersOf(id).filter((m) => m.on > from && m.on <= to).map((m) => `${name} merged ${m.name.replace(/^the merger /, '')}, so the years before and after are not like for like.`);
