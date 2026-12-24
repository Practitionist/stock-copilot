import type { LineItem } from '../../../../contracts/metrics.ts';

/**
 * Keeps one definition per line item. Companies change the XBRL tag behind "revenue" (total revenue one year,
 * customer contracts only the next), and comparing across that change shows growth that never happened. Pure.
 */
/** `derived`: worked out by subtracting one year-to-date figure from another. */
export interface Resolved { value: number; rule: string; derived?: boolean }
/** Every way a filing lets us read an item, in order of preference. */
export type Values = Map<LineItem, Resolved[]>;
export interface Dated<F extends { docEnd: string }> { filing: F; window: { start: string; end: string }; values: Values }
/** `redefined`: items that differ from the version before only because they are read under another definition. */
export interface Version<F extends { docEnd: string }> { report: Dated<F>; items: Map<LineItem, Resolved>; redefined: LineItem[] }

/** Differences that disappear at the coarser filing's rounding are not restatements. */
export const differs = (a: number, b: number) => a !== b && Math.abs(a - b) > Math.max(Math.abs(a), Math.abs(b)) * 0.0005;

export type Compatible = (item: LineItem, a: string, b: string) => boolean | null;
/**
 * Two tags mean the same thing for this company when they carry the same value for a period, in one filing or in
 * two, and never different values. A single matching quarter is not enough when others differ: that is what a
 * change of definition looks like. True: same. False: shown to differ. Null: no evidence.
 * `periods` groups every report of the same period.
 */
export function findCompatible(periods: Iterable<{ values: Values }[]>): Compatible {
  const equal = new Set<string>(), different = new Set<string>();
  const key = (item: string, a: string, b: string) => (a < b ? `${item}|${a}|${b}` : `${item}|${b}|${a}`);
  for (const reports of periods) {
    const seen = new Map<string, Resolved[]>();
    for (const { values } of reports) for (const [item, list] of values) seen.set(item, [...(seen.get(item) ?? []), ...list]);
    for (const [item, list] of seen) list.forEach((a, i) => {
      for (const b of list.slice(i + 1)) {
        if (a.rule === b.rule) continue;
        if (a.value === b.value) { if (a.value !== 0) equal.add(key(item, a.rule, b.rule)); }
        else if (differs(a.value, b.value)) different.add(key(item, a.rule, b.rule));
      }
    });
  }
  return (item, a, b) => {
    // The cover page and the balance sheet count the same shares a few weeks apart.
    if (a === b || item === 'sharesOutstanding') return true;
    const k = key(item, a, b);
    return different.has(k) ? false : equal.has(k) ? true : null;
  };
}

/** The company's own first report of a period, then every later one. */
export function fromOwnReport<R extends Dated<{ docEnd: string }>>(reports: R[]): R[] {
  const own = reports.findIndex((r) => r.filing.docEnd === r.window.end);
  return own > 0 ? reports.slice(own) : reports;
}

export interface Definitions { chosen: Map<string, Map<LineItem, string>>; breaks: Map<string, LineItem[]> }
/**
 * Works back from the newest period. An older period uses the newest definition wherever any filing gives it:
 * its own report, or the prior-year column of a later one. Where none does, the series breaks: the older period
 * keeps the definition it was reported under, and `breaks` names the first period after the change.
 */
export function chooseDefinitions(periods: Map<string, Dated<{ docEnd: string }>[]>, items: Iterable<LineItem>, compatible: Compatible): Definitions {
  const out: Definitions = { chosen: new Map([...periods.keys()].map((end) => [end, new Map()])), breaks: new Map() };
  const newestFirst = [...periods.keys()].sort().reverse();
  for (const item of new Set(items)) {
    let segment: string[] = [];
    let after = '';
    for (const end of newestFirst) {
      const reports = fromOwnReport(periods.get(end)!);
      // A figure the period's own filing did not give stays missing, so it cannot decide the definition either.
      if (!reports[0].values.has(item)) continue;
      const rules = [...new Set(reports.flatMap((r) => r.values.get(item)?.map((v) => v.rule) ?? []))];
      const fits = (rule: string) => segment.every((s) => compatible(item, s, rule) !== false) && segment.some((s) => compatible(item, s, rule) === true);
      let rule = segment.find((s) => rules.includes(s)) ?? rules.find(fits);
      if (rule === undefined) {
        if (segment.length > 0) out.breaks.set(after, [...(out.breaks.get(after) ?? []), item]);
        segment = [];
        rule = rules[0];
      }
      if (!segment.includes(rule)) segment.push(rule);
      out.chosen.get(end)!.set(item, rule);
      after = end;
    }
  }
  return out;
}

/**
 * Version 1 is what the first filing said. A later filing adds a version when it shows a different value under the
 * same definition (a restatement), or gives the value under the definition the company uses now.
 */
export function buildVersions<F extends { docEnd: string }>(reports: Dated<F>[], chosen: Map<LineItem, string>, compatible: Compatible): Version<F>[] {
  const out: Version<F>[] = [];
  for (const report of fromOwnReport(reports)) {
    const same = (item: LineItem, rule: string) => { const c = chosen.get(item); return c !== undefined && compatible(item, rule, c) === true; };
    const pick = (item: LineItem) => {
      const list = report.values.get(item) ?? [];
      return list.find((v) => v.rule === chosen.get(item)) ?? list.find((v) => same(item, v.rule));
    };
    const previous = out.at(-1);
    if (!previous) {
      out.push({ report, items: new Map([...report.values].map(([item, list]) => [item, pick(item) ?? list[0]])), redefined: [] });
      continue;
    }
    const changed: [LineItem, Resolved][] = [];
    const redefined: LineItem[] = [];
    for (const [item, before] of [...previous.items]) {
      const now = pick(item);
      if (!now) continue;
      if (!differs(before.value, now.value)) { previous.items.set(item, { ...before, rule: now.rule }); continue; }
      changed.push([item, now]);
      if (!same(item, before.rule)) redefined.push(item);
    }
    if (changed.length > 0) out.push({ report, items: new Map([...previous.items, ...changed]), redefined });
  }
  return out;
}
