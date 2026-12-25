import type { CompanyFacts } from './normalise.ts';

/**
 * Reads the XBRL file attached to one report into the shape of the SEC's "company facts", for a report whose figures are
 * not in those yet. Only facts about the whole company count: a context with a segment is a part of it. Pure.
 */
export interface ReportRef { accession: string; form: string; filedAt: string }
const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
const inside = (xml: string, name: string) => new RegExp(`<(?:\\w+:)?${name}>\\s*([^<\\s]+)\\s*</`).exec(xml)?.[1];

export function factsOfReport(xml: string, { accession, form, filedAt }: ReportRef): CompanyFacts['facts'] {
  const contexts = new Map<string, { start?: string; end: string }>();
  for (const [, tag, body] of xml.matchAll(/<(?:\w+:)?context(\s[^>]*)>([\s\S]*?)<\/(?:\w+:)?context>/g)) {
    const id = attr(tag, 'id'), end = inside(body, 'instant') ?? inside(body, 'endDate'), start = inside(body, 'startDate');
    if (id && end && !/<(?:\w+:)?(?:segment|scenario)[\s>]/.test(body)) contexts.set(id, start ? { start, end } : { end });
  }
  const units = new Map<string, string>();
  for (const [, tag, body] of xml.matchAll(/<(?:\w+:)?unit(\s[^>]*)>([\s\S]*?)<\/(?:\w+:)?unit>/g)) {
    const id = attr(tag, 'id'), measures = [...body.matchAll(/measure>\s*(?:[\w-]+:)?([\w-]+)\s*</g)].map((m) => m[1]);
    if (id && measures.length) units.set(id, measures.join('/'));
  }
  const year = Number(/<dei:DocumentFiscalYearFocus\s[^>]*>\s*(\d{4})\s*</.exec(xml)?.[1]) || null;
  /** A figure can stand in the accounts and again, rounded, in a sentence. The more exact one counts. */
  const best = new Map<string, { path: [string, string, string]; exact: number; fact: CompanyFacts['facts'][string][string]['units'][string][number] }>();
  for (const [, book, name, tag, text] of xml.matchAll(/<(ifrs-full|us-gaap|dei):(\w+)(\s[^>]*[^/])>\s*(-?[\d.]+(?:[eE][+-]?\d+)?)\s*<\//g)) {
    const context = contexts.get(attr(tag, 'contextRef') ?? ''), unit = units.get(attr(tag, 'unitRef') ?? ''), val = Number(text);
    if (!context || !unit || !Number.isFinite(val)) continue;
    const decimals = attr(tag, 'decimals'), exact = decimals === undefined || decimals === 'INF' ? Infinity : Number(decimals);
    const key = [book, name, unit, context.start, context.end].join('|');
    if ((best.get(key)?.exact ?? -Infinity) >= exact) continue;
    best.set(key, { path: [book, name, unit], exact, fact: { ...context, val, accn: accession, fy: year, fp: 'FY', form, filed: filedAt } });
  }
  const out: CompanyFacts['facts'] = {};
  for (const { path: [book, name, unit], fact } of best.values()) ((((out[book] ??= {})[name] ??= { units: {} }).units)[unit] ??= []).push(fact);
  return out;
}

/** The report's facts beside those already known. A fact the SEC gives for the same report stays. */
export function addFacts(known: CompanyFacts, more: CompanyFacts['facts']): CompanyFacts {
  const facts = structuredClone(known.facts);
  for (const [book, tags] of Object.entries(more)) for (const [name, { units }] of Object.entries(tags)) for (const [unit, list] of Object.entries(units)) {
    const there = (((facts[book] ??= {})[name] ??= { units: {} }).units)[unit] ??= [];
    there.push(...list.filter((f) => !there.some((x) => x.accn === f.accn && x.end === f.end && x.start === f.start)));
  }
  return { ...known, facts };
}
