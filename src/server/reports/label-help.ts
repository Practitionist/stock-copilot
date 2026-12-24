import 'server-only';
import { z } from 'zod';
import type { LineItem, LineMapping, ReadReport, ReportStatement } from '@/contracts';
import { defaultDeps } from '@/server/ai/deps';
import { looksLikeOrder, safeLabel } from '@/server/ai/evidence/untrusted';
import { REPORT_LABELS } from '@/server/ai/prompts';
import type { AgentRuntime } from '@/server/ai/runtime/port';
import { runTask } from '@/server/ai/task';
import { BASES } from './figures';
import { lineName } from './names';
import { WANTED } from './read/lines';

/** Where a line may be found. A model that points a balance sheet line at a cash flow row is wrong. */
const STATEMENT: Partial<Record<LineItem, ReportStatement>> = Object.fromEntries([
  ...(['revenue', 'depreciation', 'interestExpense', 'pretaxIncome', 'taxExpense', 'netIncome', 'eps', 'interestIncome', 'provisions'] as const).map((k) => [k, 'income']),
  ...(['receivables', 'inventory', 'currentAssets', 'ppeNet', 'cashAndEquivalents', 'totalAssets', 'currentLiabilities', 'totalLiabilities', 'shareholdersEquity', 'deposits', 'borrowings', 'netAdvances', 'securities'] as const).map((k) => [k, 'balance']),
  ...(['operatingCashFlow', 'capex'] as const).map((k) => [k, 'cash']),
]);
const MOST_ROWS = 150;
const outputSchema = z.object({ matches: z.array(z.object({ line: z.string().max(40), rowId: z.string().max(10) })).max(40) });

/**
 * Asks a model about labels our own list does not know. It sees names of rows, never a figure, and can only answer with
 * the id of a row. What it says is shown as a suggestion. Without AI, or without consent, nothing changes.
 */
export async function suggestLabels(read: ReadReport, input: { userId: string; filingId: string; instrumentId: string; signal?: AbortSignal }, test?: { runtime: AgentRuntime; configured: boolean }): Promise<ReadReport> {
  if (read.entityType === 'INSURER') return read;
  const wanted = WANTED[read.entityType];
  const used = new Set(BASES.flatMap((b) => read.mapping[b].flatMap((m) => m.sources.map((s) => s.rowId))));
  const open = BASES.flatMap((basis) => wanted.filter((item) => STATEMENT[item] && read.tables.some((t) => t.basis === basis && t.kind === STATEMENT[item]) && !read.mapping[basis].some((m) => m.item === item)).map((item) => ({ basis, item, key: `${basis}:${item}` })));
  const rows = read.tables.filter((t) => open.some((o) => o.basis === t.basis && STATEMENT[o.item] === t.kind)).flatMap((t) => t.rows.filter((r) => r.label && !used.has(r.id) && r.cells.some((c) => c?.value != null) && !looksLikeOrder([...r.under, r.label].join(' '))).map((r) => ({ row: r, table: t }))).slice(0, MOST_ROWS);
  if (!open.length || !rows.length) return read;
  const name = (s: string) => safeLabel(s, 100).replace(/\d[\d,.]*/g, '#');
  const result = await runTask({
    kind: 'REPORT_LABELS', purpose: 'report.labels', prompt: REPORT_LABELS, output: outputSchema, runtime: test?.runtime ?? defaultDeps().runtime, configured: test?.configured, userId: input.userId, instrumentId: input.instrumentId, signal: input.signal,
    message: `MISSING LINES (line | what it is)\n${open.map((o) => `${o.key} | ${lineName(o.item).label}: ${lineName(o.item).plain}`).join('\n')}\n\nROWS (id | statement | heading | name)\n${rows.map(({ row, table }) => `${row.id} | ${table.basis} ${table.kind} | ${name(row.under.at(-1) ?? '')} | ${name(row.label)}`).join('\n')}`,
    auditInput: { filingId: input.filingId, missing: open.length, rows: rows.length },
  });
  if (!result.ok) return read;
  const taken = new Set<string>();
  const found = result.output.matches.flatMap(({ line, rowId }): (LineMapping & { basis: (typeof BASES)[number] })[] => {
    const want = open.find((o) => o.key === line), hit = rows.find((r) => r.row.id === rowId);
    if (!want || !hit || taken.has(line) || taken.has(rowId) || hit.table.basis !== want.basis || hit.table.kind !== STATEMENT[want.item]) return [];
    taken.add(line).add(rowId);
    return [{ basis: want.basis, item: want.item, sources: [{ rowId, sign: 1 }], by: 'AI' }];
  });
  return { ...read, mapping: { CONSOLIDATED: [...read.mapping.CONSOLIDATED, ...pick('CONSOLIDATED')], STANDALONE: [...read.mapping.STANDALONE, ...pick('STANDALONE')] } };
  function pick(basis: (typeof BASES)[number]): LineMapping[] { return found.filter((f) => f.basis === basis).map(({ item, sources, by }) => ({ item, sources, by })); }
}
