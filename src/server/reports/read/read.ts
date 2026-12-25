import type { ReadReport, ReadTable, ReportBasis, ReportStatement } from '../../../contracts/report.ts';
import { panelsOf, sheetsOf, sideTexts, type PageText } from './layout.ts';
import { entityOf, mapLines, plainLabel } from './lines.ts';
import { yearLabel } from '../names.ts';
import { printedPages } from './printed.ts';
import { readTable, type RawTable } from './table.ts';

/** Rows that only this statement has. They tell a real statement from a page that mentions one. */
const SIGNS: Record<ReportStatement, readonly RegExp[]> = {
  balance: [/^total assets$/, /^total (?:equity|capital) and liabilities$|^total liabilities and equity$/, /^(?:equity )?share capital$|^capital$/, /^other equity$|^reserves and surplus$/, /^inventories$|^advances$|^loans$/, /^trade (?:receivables|payables)$/, /^cash and (?:cash equivalents|balances)/, /^total (?:non-? ?)?current (?:assets|liabilities)$/, /^deposits$/, /^total$/, /^total equity$/, /^borrowings$/, /^property,? plant/, /^investments$/],
  income: [/^(?:total )?revenue from operations$|^interest earned$/, /^other income$/, /^total (?:income|expenses)$/, /^finance costs?$|^interest expended$/, /^(?:profit|loss).*before tax/, /^(?:net )?profit.*for the (?:year|period)$/, /^current tax$|^deferred tax|tax expense/, /^basic\b|earnings per/, /^operating expenses$/, /^provisions and contingencies$/, /^depreciation/, /^employee benefits? expense/],
  cash: [/operating activities$/, /investing activities$/, /financing activities$/, /^(?:net )?(?:increase|decrease|\(decrease\)).*cash/, /^cash and cash equivalents at the/, /working capital/, /^(?:profit|net profit).*before tax/, /^(?:proceeds|purchase|repayment)/],
};
const ENOUGH = 3;
const signs = (kind: ReportStatement, t: RawTable) => { const names = t.rows.flatMap((r) => [plainLabel(r.label), ...r.under.map(plainLabel)]); return SIGNS[kind].filter((s) => names.some((n) => s.test(n))).length; };

/** Has everything a statement ends with, so a following table is another one. */
function isComplete(kind: ReportStatement, t: RawTable): boolean {
  const names = t.rows.map((r) => plainLabel(r.label));
  const has = (p: RegExp) => names.some((n) => p.test(n));
  if (kind === 'balance') return (has(/^total assets$/) && has(/^total (?:equity|capital|liabilities).* and (?:liabilities|equity)$/)) || names.filter((n) => /^(?:grand )?total$/.test(n)).length >= 2;
  if (kind === 'income') return has(/^(?:-\s*)?(?:basic|diluted)\b|^(?:basic|diluted).*per share|^earnings? per/);
  return has(/^cash and cash equivalents.*(?:end|close|closing|as at)/) || (has(/financing activities$/) && has(/(?:increase|decrease)/));
}

export const pagesNeeded = (pages: readonly number[]) => [...new Set(pages.flatMap((p) => [p, p + 1]))].sort((a, b) => a - b);

/** Finds the statements on the pages given and rebuilds their rows. Pure: the same pages always give the same result. */
export function readReport(pages: readonly PageText[]): ReadReport {
  const notes: string[] = [];
  const found: { kind: ReportStatement; basis: ReportBasis; stated: boolean; table: RawTable; pages: number[]; score: number }[] = [];
  let open: (typeof found)[number] | null = null;
  let quarters = false;
  const sheets = new Map(pages.map((p) => [p.page, sheetsOf(p)]));
  for (const page of [...pages].sort((a, b) => a.page - b.page)) {
    // The heading of a page belongs to both halves when two tables stand side by side.
    const sides = sideTexts(page);
    for (const lines of sheets.get(page.page)!.flatMap(panelsOf)) {
      const t = readTable(lines, page.page, sides);
      if (!t || t.rows.length < 3) continue;
      if (t.partYear) { quarters = true; open = null; continue; }
      const near: boolean = open !== null && page.page - open.pages.at(-1)! <= 1;
      const goesOn: boolean = open !== null && near && !isComplete(open.kind, open.table) && (t.kind === null ? signs(open.kind, t) >= 1 : t.kind === open.kind && (t.basis === null || t.basis === open.basis || !open.stated)) && !(t.standard && open.table.standard && t.standard !== open.table.standard) && (t.periods.length ? sameDays(t, open.table) : t.columns === open.table.columns);
      if (open && goesOn) {
        open.table = { ...open.table, unit: open.table.unit ?? t.unit, standard: open.table.standard ?? t.standard, rows: [...open.table.rows, ...inherit(open.table, t)] };
        if (!open.pages.includes(page.page)) open.pages.push(page.page);
        open.score = signs(open.kind, open.table);
        continue;
      }
      const kind = t.kind;
      if (!kind || !t.periods.length || signs(kind, t) < (isComplete(kind, t) ? 2 : ENOUGH)) { open = null; continue; }
      open = { kind, basis: t.basis ?? 'STANDALONE', stated: t.basis !== null, table: t, pages: [page.page], score: signs(kind, t) };
      found.push(open);
    }
  }

  // Some companies print the group accounts twice, under Indian rules and under IFRS, with different figures. One set is read, never a mix.
  for (const basis of ['CONSOLIDATED', 'STANDALONE'] as const) {
    const sets = setsOf(found.filter((f) => f.basis === basis)), international = sets.filter((x) => x.standard === 'IFRS'), others = sets.filter((x) => x.standard !== 'IFRS');
    if (!international.length || !others.length) continue;
    // Accounts that say they follow Indian rules come first. When the others say nothing, the fuller set is the accounts and the rest an extract.
    const indian = others.filter((x) => x.standard === 'INDIAN'), most = (list: typeof sets) => Math.max(...list.map((x) => x.statements.length));
    const kept = indian.length ? indian : most(others) >= most(international) ? others : international;
    for (const f of sets.filter((x) => !kept.includes(x)).flatMap((x) => x.statements)) found.splice(found.indexOf(f), 1);
    const from = (list: typeof sets) => list[0].statements[0].pages[0];
    notes.push(kept === international ? `We read the accounts under international rules (IFRS), from page ${from(international)}. A shorter set, from page ${from(others)}, does not name its rules and was left out.`
      : `The report also has accounts under international rules (IFRS), from page ${from(international)}. We read the ones ${indian.length ? 'under Indian rules' : `from page ${from(others)}, which do not name their rules`}.`);
  }
  const chosen: typeof found = [];
  for (const basis of ['CONSOLIDATED', 'STANDALONE'] as const) for (const kind of ['balance', 'income', 'cash'] as const) {
    const all = found.filter((f) => f.kind === kind && f.basis === basis).sort((a, b) => b.score - a.score || a.pages[0] - b.pages[0]);
    if (all[0]) chosen.push(all[0]);
    if (all.length > 1 && all[1].score === all[0].score) notes.push(`We found more than one ${KIND_NAME[kind]} (${BASIS_NAME[basis]}). We read the one on page ${all[0].pages[0]}, not page ${all[1].pages[0]}.`);
  }
  chosen.sort((a, b) => (a.basis === b.basis ? 0 : a.basis === 'CONSOLIDATED' ? -1 : 1));
  // A company whose pages do not say so prints standalone accounts. The person is asked to check.
  const tables = chosen.map(({ kind, basis, stated, table, pages: on }, i): ReadTable => ({
    id: `t${i + 1}`, kind, basis, basisStated: stated, title: (table.title ?? '').slice(0, 160), pages: on, unit: table.unit, periods: table.periods,
    rows: table.rows.slice(0, 200).map((r, n) => ({ id: `t${i + 1}r${n + 1}`, label: r.label.slice(0, 200), under: r.under.map((u) => u.slice(0, 120)), places: r.places, cells: r.cells })),
  }));
  shareUnits(tables, notes);
  for (const { end, label, kind } of changesIn(tables)) {
    const text = `In ${yearLabel(end)} the company ${kind === 'merger' ? 'took over another business' : 'split off a part of its business'} (“${label}”). Growth in that year is not like for like.`;
    if (!notes.some((n) => n.startsWith(text.slice(0, text.indexOf('('))))) notes.push(text);
  }
  if (quarters) notes.push('We skipped a table with quarterly or half-yearly columns. We read full years only.');
  const entityType = entityOf(tables);
  const mapping = Object.fromEntries((['CONSOLIDATED', 'STANDALONE'] as const).map((b) => [b, entityType === 'INSURER' ? [] : mapLines(tables.filter((t) => t.basis === b), entityType)])) as ReadReport['mapping'];
  return { entityType, tables, mapping, notes, printed: printedPages([...sheets].map(([page, own]) => ({ page, sheets: own })), tables.flatMap((t) => t.pages)) };
}
/** Statements in a row that belong together: a second balance sheet, or another standard, starts a new set. What one page says of its rules holds for its set. */
function setsOf<T extends { kind: ReportStatement; table: Pick<RawTable, 'standard'> }>(statements: readonly T[]): { standard: RawTable['standard']; statements: T[] }[] {
  const sets: { standard: RawTable['standard']; statements: T[] }[] = [];
  for (const s of statements) {
    const last = sets.at(-1), { standard } = s.table;
    if (!last || last.statements.some((x) => x.kind === s.kind) || (standard && last.standard && standard !== last.standard)) sets.push({ standard, statements: [s] });
    else { last.statements.push(s); last.standard ??= standard; }
  }
  return sets;
}
/** Accounts that take in another company, or give up a part of this one, in the middle of the row of years say so in their own rows. */
export interface BusinessChange { basis: ReportBasis; end: string; kind: 'merger' | 'demerger'; label: string }
const CHANGES = [['demerger', /\bde-? ?merger\b/], ['merger', /\b(?:on|upon|through|pursuant to|adjustment for) (?:the )?(?:amalgamation|merger)\b/]] as const;
export function changesIn(tables: readonly ReadTable[]): BusinessChange[] {
  const found = new Map<string, BusinessChange>();
  for (const t of tables) for (const r of t.rows) {
    const kind = CHANGES.find(([, p]) => p.test(plainLabel(r.label)))?.[0];
    if (kind) t.periods.forEach((p, i) => { const key = `${t.basis}${p.end}`; if (r.cells[i]?.value && !found.has(key)) found.set(key, { basis: t.basis, end: p.end, kind, label: r.label }); });
  }
  return [...found.values()];
}
const KIND_NAME = { balance: 'balance sheet', income: 'profit and loss statement', cash: 'cash flow statement' } as const;
const BASIS_NAME = { CONSOLIDATED: 'group', STANDALONE: 'company alone' } as const;

const sameDays = (a: RawTable, b: RawTable) => a.periods.length === b.periods.length && a.periods.every((p, i) => p.end === b.periods[i].end);
/** On a second page the first rows can still belong to the heading at the foot of the first. */
function inherit(before: RawTable, next: RawTable) {
  const last = before.rows.at(-1)?.under ?? [];
  const firstHeading = next.rows.findIndex((r) => r.under.length > 0);
  return next.rows.map((r, i) => (r.under.length === 0 && (firstHeading < 0 || i < firstHeading) ? { ...r, under: last } : r));
}
/** A page without its own unit takes the one every other page of the same accounts states. It says so. */
function shareUnits(tables: ReadTable[], notes: string[]): void {
  for (const t of tables.filter((x) => !x.unit)) {
    const others = tables.filter((o) => o.unit && o.basis === t.basis);
    const units = new Set(others.map((o) => `${o.unit!.factor}${o.unit!.currency}`));
    if (units.size !== 1) { notes.push(`The page of the ${KIND_NAME[t.kind]} (${BASIS_NAME[t.basis]}) does not say whether amounts are in lakh, crore or another unit. Choose it below.`); continue; }
    t.unit = others[0].unit;
    notes.push(`The ${KIND_NAME[t.kind]} (${BASIS_NAME[t.basis]}) does not state its unit. We used the one of the other pages: ${others[0].unit!.text}.`);
  }
}
