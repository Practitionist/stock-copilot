import 'server-only';
import { LINE_ITEMS, type StatementItems, type StatementLineKey, type StatementLines } from '@/contracts';
import type { StatementPeriod } from '@/generated/prisma/client';
import { db } from '@/server/db';
import { visibleLicences } from '@/server/policy';
import { readDefinition } from './definition-breaks';
import { statementBasis } from './metrics';
import { isoDay, parseItems } from './statements';

/** The gaps we fill are exact by definition: gross profit = revenue - cost of revenue. Anything else stays null. */
export function toLines(items: StatementItems): Pick<StatementLines, 'values' | 'derived'> {
  const values = Object.fromEntries([...LINE_ITEMS, 'operatingExpenses'].map((k) => [k, items[k as keyof StatementItems] ?? null])) as Record<StatementLineKey, number | null>;
  const derived: StatementLineKey[] = [];
  const fill = (key: StatementLineKey, a: number | null, b: number | null) => { if (values[key] === null && a !== null && b !== null) { values[key] = a - b; derived.push(key); } };
  fill('grossProfit', values.revenue, values.costOfRevenue);
  fill('costOfRevenue', values.revenue, values.grossProfit);
  fill('operatingExpenses', values.grossProfit, values.ebit);
  return { values, derived };
}

export async function getStatementLines(id: string, opts: { periodType?: 'ANNUAL' | 'QUARTER'; limit?: number } = {}): Promise<StatementLines[]> {
  const basis = await statementBasis(id);
  if (!basis) return [];
  const rows = await db.statementPeriod.findMany({
    where: { instrumentId: id, basis, periodType: opts.periodType ?? 'ANNUAL', supersededById: null, licence: { in: visibleLicences() } },
    orderBy: { periodEnd: 'desc' }, take: Math.min(Math.max(opts.limit ?? 10, 1), 40),
  });
  return rows.map(toStatementLines);
}
export function toStatementLines(r: StatementPeriod): StatementLines {
  return {
    periodType: r.periodType, periodEnd: isoDay(r.periodEnd), fiscalLabel: r.fiscalLabel, currency: r.currency, ...toLines(parseItems(r.items)), breaks: readDefinition(r.items).breaks,
    provenance: { source: r.source, sourceUrl: r.sourceUrl, asOf: isoDay(r.periodEnd), licence: r.licence },
  };
}
