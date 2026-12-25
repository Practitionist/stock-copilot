/**
 * Records a small, real slice of public SEC data so CI and offline development can run the true ingest path.
 *   node --conditions=react-server --import tsx scripts/record-sec-fixture.ts          figures; keeps text recorded before
 *   ... scripts/record-sec-fixture.ts --text [--only CIK,CIK]                                 also records annual report text
 * Report text comes from www.sec.gov, which refuses clients that do not name themselves: set SEC_USER_AGENT to the
 * company name and a shared business contact first (never a person's). Figures come from data.sec.gov.
 * Trimmed, never altered: only the tags, filings and paragraphs listed below are kept. Results: tests/fixtures/sec.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import type { Block } from '@/server/filings/chunk';
import { markSections } from '@/server/filings/chunk';
import { htmlToBlocks } from '@/server/filings/html';
import { withNewestReport } from '@/server/market/providers/sec/adapter';
import { secFetch, secJson } from '@/server/market/providers/sec/client';
import { archiveUrl, newestAnnual, submissionsSchema } from '@/server/market/providers/sec/filings';
import { INDIAN_FILERS } from '@/server/market/providers/sec/india';
import { addFacts, factsOfReport } from '@/server/market/providers/sec/instance';
import { companyFactsSchema, normaliseCompanyFacts, type CompanyFacts } from '@/server/market/providers/sec/normalise';
import { hasAnnualReports } from '@/server/market/providers/annual-reports/figures';
import { RULE_TAGS } from '@/server/market/providers/sec/tags';

const OUT = path.join(process.cwd(), 'tests/fixtures/sec');
/** Eleven years of yearly reports give ten years of growth. Quarterly reports only need the last few years. */
const FIRST_ANNUAL = '2015-06-01', FIRST_QUARTERLY = '2023-01-01';
interface Company { cik: string; annualForm: '10-K' | '20-F'; annualText: number }
const COMPANIES: readonly Company[] = [
  { cik: '0000320193', annualForm: '10-K', annualText: 2 }, // Apple
  { cik: '0000019617', annualForm: '10-K', annualText: 0 }, // JPMorgan Chase
  { cik: '0000789019', annualForm: '10-K', annualText: 1 }, // Microsoft
  { cik: '0001045810', annualForm: '10-K', annualText: 1 }, // NVIDIA
  { cik: '0001652044', annualForm: '10-K', annualText: 0 }, // Alphabet
  { cik: '0001018724', annualForm: '10-K', annualText: 0 }, // Amazon
  { cik: '0000909832', annualForm: '10-K', annualText: 0 }, // Costco
  { cik: '0000021344', annualForm: '10-K', annualText: 1 }, // Coca-Cola
  ...INDIAN_FILERS.map((f): Company => ({ cik: f.cik, annualForm: '20-F', annualText: 1 })),
];
/** Sections worth asking about, and how many blocks of each to keep. */
const KEEP: Record<Company['annualForm'], readonly [RegExp, number][]> = {
  '10-K': [[/Item 1A\./, 24], [/Item 7\./, 60]],
  '20-F': [[/Item 3\./, 24], [/Item 5\./, 60]],
};
/** HDFC Bank's 20-F has no "Item" headings, so its parts are found by their titles. */
const TITLES: readonly [RegExp, number][] = [[/^risk factors$/i, 24], [/^management.s discussion and analysis/i, 60]];
function excerptOf(blocks: readonly Block[], form: Company['annualForm']): Block[] {
  const byItem = KEEP[form].flatMap(([section, count]) => blocks.filter((b) => section.test(b.section ?? '')).slice(0, count));
  if (byItem.length > 0) return byItem;
  return TITLES.flatMap(([title, count]) => { const at = blocks.findIndex((b) => b.kind === 'text' && title.test(b.text)); return at < 0 ? [] : blocks.slice(at, at + count); });
}
const RESULT_NOTICES = 6;

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function toHtml(blocks: readonly Block[], url: string): string {
  const out: string[] = [];
  let table: number | undefined;
  for (const b of blocks) {
    if (b.kind === 'row') {
      if (table !== b.table) out.push(table === undefined ? '<table>' : '</table><table>');
      table = b.table;
      out.push(`<tr>${b.text.split(' | ').map((c) => `<td>${escape(c)}</td>`).join('')}</tr>`);
      continue;
    }
    if (table !== undefined) { out.push('</table>'); table = undefined; }
    out.push(`<p>${escape(b.text)}</p>`);
  }
  if (table !== undefined) out.push('</table>');
  return `<!-- Excerpt of a public SEC filing, text unchanged: ${url} -->\n<html><body>\n${out.join('\n')}\n</body></html>\n`;
}

const days = (f: { start?: string; end: string }) => (f.start ? (Date.parse(f.end) - Date.parse(f.start)) / 86_400_000 : null);
/** Drops filings and columns we never read. What stays is exactly as the SEC sent it. */
function trimFacts(facts: CompanyFacts): CompanyFacts {
  const annual = (form: string) => /^(10-K|20-F|8-K)/.test(form); // an 8-K can carry a restated year;
  const wanted = (f: CompanyFacts['facts'][string][string]['units'][string][number]) => {
    const n = days(f);
    return annual(f.form) ? f.filed >= FIRST_ANNUAL && (n === null || n >= 350) : f.form.startsWith('10-Q') && f.filed >= FIRST_QUARTERLY;
  };
  const trim = (tags: CompanyFacts['facts'][string] | undefined, tagWanted: (tag: string) => boolean) => Object.fromEntries(Object.entries(tags ?? {}).flatMap(([tag, { units }]) => {
    if (!tagWanted(tag)) return [];
    const left = Object.entries(units).flatMap(([unit, list]) => { const kept = list.filter(wanted); return kept.length ? [[unit, kept] as const] : []; });
    return left.length ? [[tag, { units: Object.fromEntries(left) }] as const] : [];
  }));
  const rulebook = facts.facts['ifrs-full'] ? 'ifrs-full' : 'us-gaap';
  return { cik: facts.cik, entityName: facts.entityName, facts: { dei: trim(facts.facts.dei, (t) => t === 'EntityCommonStockSharesOutstanding'), [rulebook]: trim(facts.facts[rulebook], (t) => RULE_TAGS.has(t)) } };
}

/** Keeps the facts we read about the whole company, with their dates and units, as the SEC wrote them. */
function trimReport(xml: string, url: string): string {
  const all = (name: string) => [...xml.matchAll(new RegExp(`<(?:\\w+:)?${name}\\s[^>]*id="([^"]+)"[^>]*>[\\s\\S]*?</(?:\\w+:)?${name}>`, 'g'))];
  const whole = new Map(all('context').filter(([body]) => !/<(?:\w+:)?(?:segment|scenario)[\s>]/.test(body)).map(([body, id]) => [id, body]));
  const facts = [...xml.matchAll(/<(?:ifrs-full|dei):(\w+)\s[^>]*contextRef="([^"]+)"[^>]*>[^<]*<\/[^>]+>/g)].filter(([, tag, context]) => (RULE_TAGS.has(tag) || tag === 'DocumentFiscalYearFocus') && whole.has(context));
  const used = (name: string) => new Set(facts.map(([fact]) => new RegExp(`${name}="([^"]+)"`).exec(fact)?.[1]));
  const contexts = used('contextRef'), units = used('unitRef');
  return [`<?xml version="1.0" encoding="utf-8"?>`, `<!-- Part of a public SEC filing, figures unchanged: ${url} -->`, '<xbrl>', ...[...whole].filter(([id]) => contexts.has(id)).map(([, body]) => body), ...all('unit').filter(([, id]) => units.has(id)).map(([body]) => body), ...facts.map(([fact]) => fact), '</xbrl>', ''].join('\n').replace(/\n\s+/g, '\n');
}

/** The offline copy must give the same figures as the full data, so a trim that changes a figure is reported. */
function assertSameFigures(full: CompanyFacts, trimmed: CompanyFacts, cik: string) {
  const filer = INDIAN_FILERS.find((f) => f.cik === cik);
  for (const lender of [false, true]) {
    const read = (facts: CompanyFacts) => new Map(normaliseCompanyFacts(facts, { lender, indianFiler: filer !== undefined, maxAnnual: 10, maxQuarters: 9 }).map((s) => [`${s.periodType} ${s.periodEnd}`, s.items]));
    const before = read(full);
    for (const [period, items] of read(trimmed)) if (JSON.stringify(items) !== JSON.stringify(before.get(period))) console.warn(cik, lender ? 'lender' : 'general', period, 'differs from the full data', JSON.stringify(before.get(period)), JSON.stringify(items));
  }
}

const indexSchema = z.object({ documents: z.record(z.string(), z.string()) });
/** Report text already in the repository, so refreshing the figures does not need www.sec.gov. */
async function recordedText(dir: string): Promise<Map<string, string>> {
  try { return new Map(Object.entries(indexSchema.parse(JSON.parse(await readFile(path.join(dir, 'index.json'), 'utf8'))).documents).filter(([, file]) => file.endsWith('.htm'))); } catch { return new Map(); }
}

async function record({ cik, annualForm, annualText }: Company, withNewText: boolean) {
  const dir = path.join(OUT, `CIK${cik}`);
  const subUrl = `https://data.sec.gov/submissions/CIK${cik}.json`, factsUrl = `https://data.sec.gov/api/xbrl/companyfacts/CIK${cik}.json`;
  const sub = submissionsSchema.parse(await secJson(subUrl));
  const facts = companyFactsSchema.parse(await secJson(factsUrl));
  const files = new Map<string, string>();

  const r = sub.filings.recent;
  const of = (form: string) => r.form.flatMap((f, i) => (f === form ? [i] : []));
  const urlOf = (i: number) => archiveUrl(cik, r.accessionNumber[i], r.primaryDocument[i]);
  const documents = await recordedText(dir);
  const annual = of(annualForm).slice(0, 11);
  if (withNewText) for (const i of annual.slice(0, annualText)) {
    const bytes = await secFetch(urlOf(i), 40 * 1024 * 1024);
    if (!bytes) throw new Error(`Missing document ${urlOf(i)}`);
    const blocks = markSections(htmlToBlocks(new TextDecoder().decode(bytes)));
    const excerpt = excerptOf(blocks, annualForm);
    if (excerpt.length === 0) { console.warn(cik, r.reportDate[i], 'no recognisable sections, text not kept'); continue; }
    const file = `${r.reportDate[i]}-${annualForm}-excerpt.htm`;
    files.set(file, toHtml(excerpt, urlOf(i)));
    documents.set(urlOf(i), file);
  }
  // Figures the SEC's table of facts does not have yet are read from the report itself. Not for companies whose accounts come from their own reports.
  const newest = INDIAN_FILERS.some((f) => f.cik === cik && !hasAnnualReports(f.instrumentId)) ? newestAnnual(cik, sub) : null;
  let whole = facts;
  if (newest) whole = await withNewestReport(facts, cik, sub);
  if (newest && whole !== facts) {
    const file = path.basename(new URL(newest.url).pathname);
    files.set(file, trimReport(new TextDecoder().decode((await secFetch(newest.url, 60 * 1024 * 1024))!), newest.url));
    documents.set(newest.url, file);
    const small = addFacts(trimFacts(facts), factsOfReport(files.get(file)!, newest));
    assertSameFigures(whole, small, cik);
  }
  const notices = of('8-K').filter((i) => r.items[i].split(',').includes('2.02')).slice(0, RESULT_NOTICES);
  const kept = [...annual, ...of('10-Q').slice(0, 9), ...notices].sort((a, b) => a - b);
  // Documents that are not recorded lose their file name, so ingest links to the filing's index page and does not ask for them.
  // The newest report whose figures are recorded keeps the name of that file, which is how ingest finds them.
  const nameOf = (i: number) => (documents.has(urlOf(i)) ? r.primaryDocument[i] : newest && documents.has(newest.url) && r.accessionNumber[i] === newest.accession ? path.basename(new URL(newest.url).pathname) : '');
  const column = (name: keyof typeof r) => kept.map((i) => (name === 'primaryDocument' ? nameOf(i) : r[name][i]));
  files.set('submissions.json', JSON.stringify({ name: sub.name, sic: sub.sic, sicDescription: sub.sicDescription, filings: { recent: Object.fromEntries((Object.keys(r) as (keyof typeof r)[]).map((k) => [k, column(k)])) } }));
  const trimmed = trimFacts(facts);
  assertSameFigures(facts, trimmed, cik);
  files.set('companyfacts.json', JSON.stringify(trimmed));
  files.set('index.json', JSON.stringify({ cik, recordedAt: new Date().toISOString().slice(0, 10), documents: { [subUrl]: 'submissions.json', [factsUrl]: 'companyfacts.json', ...Object.fromEntries(documents) } }, null, 2));
  await mkdir(dir, { recursive: true });
  for (const [name, text] of files) { await writeFile(path.join(dir, name), text.endsWith('\n') ? text : `${text}\n`); console.log(cik, name, `${Math.round(text.length / 1024)} KB`); }
}
async function main() {
  const { values } = parseArgs({ options: { text: { type: 'boolean', default: false }, only: { type: 'string' } } });
  const only = values.only?.split(',').map((c) => c.trim().padStart(10, '0'));
  for (const company of COMPANIES) if (!only || only.includes(company.cik)) await record(company, values.text);
}
main().then(() => process.exit(0), (e: unknown) => { console.error(e); process.exit(1); });
