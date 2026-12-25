/**
 * Reads real annual reports through the code the product uses and says what came out, compared with figures a person read
 * from the same pages (tests/fixtures/reports/real.json). The reports are not in this repository: they belong to their
 * companies. Usage: npm run reports:check -- <folder> [--only FY2024] [--skip FY2023] [--rows]
 * Expects <folder>/<company>/<name>.pdf. Says so and stops when the folder is not there. No AI and no database.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { ReportBasis, ReportStatement } from '../src/contracts/report.ts';
import type { LineItem } from '../src/contracts/metrics.ts';
import { pdfToChunks } from '../src/server/filings/pdf.ts';
import { measure } from '../src/server/reports/accuracy.ts';
import { checksOf } from '../src/server/reports/checks.ts';
import { accountsOf } from '../src/server/reports/figures.ts';
import { pagesToRead } from '../src/server/reports/find-pages.ts';
import { WANTED } from '../src/server/reports/read/lines.ts';
import { readStatements } from '../src/server/reports/reading.ts';

/** `factor` is the printed unit in rupees. Figures are as printed; earnings per share are in rupees. */
interface Printed { factor: number; pages: Record<ReportStatement, number[]>; years: Record<string, Partial<Record<LineItem, number>>> }
interface Known { entityType: string; note?: string; accounts: Partial<Record<ReportBasis, Printed>> }

const args = process.argv.slice(2), value = (flag: string) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
const known = JSON.parse(readFileSync(new URL('../tests/fixtures/reports/real.json', import.meta.url), 'utf8')) as Record<string, Known>;

async function one(file: string, name: string) {
  const start = Date.now(), bytes = new Uint8Array(readFileSync(file)), truth = known[name];
  const { pages, chunks } = await pdfToChunks(bytes), uploaded = Date.now();
  const texts = [...Map.groupBy(chunks.filter((c) => c.page !== null), (c) => c.page!)].map(([page, list]) => ({ page, text: list.map((c) => c.text).join('\n') }));
  const wanted = pagesToRead(texts), read = await readStatements(bytes, wanted);
  console.log(`${pages} pages. Looked closely at ${wanted.length}. ${read.entityType}${truth && truth.entityType !== read.entityType ? `, SHOULD BE ${truth.entityType}` : ''}`);
  console.log(`upload ${((uploaded - start) / 1000).toFixed(1)} s, reading ${((Date.now() - uploaded) / 1000).toFixed(1)} s, most memory ${Math.round(process.resourceUsage().maxRSS / 1024)} MB`);
  for (const basis of ['CONSOLIDATED', 'STANDALONE'] as const) for (const kind of ['balance', 'income', 'cash'] as const) {
    const t = read.tables.find((x) => x.basis === basis && x.kind === kind), right = truth?.accounts[basis]?.pages[kind];
    if (!t && !right) continue;
    const verdict = !right ? '' : right.join() === t?.pages.join() ? 'right pages' : `WRONG: should be ${right.join(', ')}${right.every((p) => wanted.includes(p)) ? '' : ' (not looked at)'}`;
    console.log(`  ${basis.toLowerCase()} ${kind}: ${t ? `page ${t.pages.join(', ')}, ${t.unit?.text ?? 'NO UNIT'}, ${t.periods.map((p) => p.end + (p.restated ? ' restated' : '')).join(' and ')}, ${t.rows.length} rows` : 'not found'}. ${verdict}`);
    if (t && args.includes('--rows')) for (const r of t.rows) console.log(`      ${r.id} ${r.under.join(' > ')} | ${r.label} | ${r.cells.map((c) => c?.text ?? '').join(' | ')}`);
  }
  for (const a of accountsOf(read)) {
    console.log(`  ${a.basis.toLowerCase()}`);
    for (const m of a.mapping) console.log(`    ${m.item}: ${a.periods.map(({ end }) => { const t = a.traced.get(end)![m.item]; return t ? `${end.slice(0, 4)} ${t.from.map((f) => `${f.sign < 0 ? '-' : ''}${f.text}`).join(' + ')} (p${[...new Set(t.from.flatMap((f) => f.places.map((p) => p.page)))].join()})` : `${end.slice(0, 4)} blank`; }).join('; ')}`);
    if (read.entityType !== 'INSURER') console.log(`    not found: ${WANTED[read.entityType].filter((w) => !a.mapping.some((m) => m.item === w)).join(', ') || 'nothing'}`);
    const checks = checksOf(a);
    console.log(`    checks: ${checks.filter((c) => c.status === 'PASSED').length} passed`);
    for (const c of checks.filter((x) => x.status === 'FAILED')) console.log(`      FAILED ${c.label}. ${c.detail ?? ''}`);
  }
  for (const n of read.notes) console.log(`  note: ${n}`);
  if (!truth) { console.log('  No known figures for this report.'); return; }
  const full = Object.fromEntries(Object.entries(truth.accounts).map(([basis, p]) => [basis, Object.fromEntries(Object.entries(p.years).map(([end, items]) => [end, Object.fromEntries(Object.entries(items).map(([k, v]) => [k, k === 'eps' ? v : v * p.factor]))]))]));
  const m = measure(read, full);
  for (const w of m.wrong) console.log(`  WRONG ${w}`);
  for (const w of m.missing) console.log(`  MISSING ${w}`);
  // A figure for something the page does not print, or that nobody checked, is not counted as right.
  const extra = accountsOf(read).flatMap((a) => a.periods.flatMap((p) => Object.keys(a.items.get(p.end)!).filter((k) => full[a.basis]?.[p.end]?.[k] === undefined).map((k) => `${a.basis} ${p.end} ${k}`)));
  for (const e of extra) console.log(`  NOT EXPECTED ${e}`);
  console.log(`RESULT ${name}: ${m.right} right, ${m.wrong.length} wrong, ${m.missing.length} missing, ${extra.length} not expected, of ${m.total}`);
}

if (value('--one')) void one(value('--one')!, value('--name')!);
else {
  const folder = args[0];
  if (!folder || !existsSync(folder)) console.log('No folder of annual reports, so nothing to check. Usage: npm run reports:check -- <folder>');
  else {
    const files = readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.pdf') && (!value('--only') || f.includes(value('--only')!)) && !(value('--skip') && f.includes(value('--skip')!))).sort();
    const results: string[] = [];
    for (const f of files) {
      const name = f.replaceAll(path.sep, '/').replace(/\.pdf$/, '');
      // Each in its own process, so that time and memory are its own.
      const r = spawnSync(process.execPath, [...process.execArgv, process.argv[1], '--one', path.join(folder, f), '--name', name, ...(args.includes('--rows') ? ['--rows'] : [])], { encoding: 'utf8', maxBuffer: 64e6 });
      console.log(`\n=== ${name}\n${r.stdout.trimEnd()}`);
      if (r.status !== 0) console.log(r.stderr.split('\n').filter((l) => /Error/.test(l)).slice(0, 2).join('\n'));
      results.push(/^RESULT (.*)$/m.exec(r.stdout)?.[1] ?? `${name}: ${r.status === 0 ? 'no known figures' : 'could not be read'}`);
    }
    console.log(`\n${results.join('\n')}`);
    // A blank is honest. A wrong figure, or a report that cannot be opened, is not.
    if (results.some((r) => /could not be read|[1-9]\d* wrong/.test(r))) process.exitCode = 1;
  }
}
