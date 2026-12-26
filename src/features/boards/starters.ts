import type { Board, BoardCompany, BoardOperation } from '../../contracts/board.ts';
import { SCENARIO_YEARS } from '../../contracts/scenario.ts';
import { applyOperations } from '../../lib/board/reduce.ts';

export interface Starter { label: string; hint: string; operations: BoardOperation[] }

/** Blocks a person can put on a board without asking for them. Only those the board would accept for these companies. */
export function starters(board: Board, companies: readonly BoardCompany[]): Starter[] {
  const [first] = companies;
  if (!first) return [];
  const one = companies.length === 1, lender = companies.every((c) => c.entityType !== 'GENERAL'), general = companies.every((c) => c.entityType === 'GENERAL');
  const add = (block: Extract<BoardOperation, { op: 'addBlock' }>['block']): BoardOperation[] => [{ op: 'addBlock', block }];
  const each = companies.slice(0, 1);
  const all: Starter[] = [
    { label: 'Key figures', hint: 'The latest full year', operations: add({ type: 'tiles', metricKeys: lender ? ['net_income', 'nim', 'gross_npa', 'capital_adequacy', 'casa', 'roe'] : general ? ['revenue', 'net_income', 'operating_margin', 'roce', 'fcf', 'debt_to_equity'] : ['net_income', 'net_margin', 'roe'] }) },
    ...(one ? [] : [{ label: 'Side by side', hint: 'One table for all of them', operations: add({ type: 'compare', over: 'latest', metricKeys: general ? ['revenue', 'revenue_growth_yoy', 'operating_margin', 'net_margin', 'roce', 'debt_to_equity'] : ['net_income', 'net_margin', 'roe', 'roa'] }) }]),
    ...(lender ? [
      { label: 'Bad loans', hint: one ? 'Gross and net NPA, year by year' : 'Gross NPA, in order', operations: add(one ? { type: 'chart', kind: 'line', metricKeys: ['gross_npa', 'net_npa'] } : { type: 'chart', kind: 'rank', metricKeys: ['gross_npa'] }) },
      ...(one ? [] : [{ label: 'Bad loans over time', hint: 'Net NPA, a line for each', operations: add({ type: 'chart', kind: 'line', metricKeys: ['net_npa'] }) }]),
      { label: 'Asset quality', hint: 'Bad loans and what is set aside for them', operations: add(one ? { type: 'tiles', metricKeys: ['gross_npa', 'net_npa', 'provision_coverage', 'credit_cost'] } : { type: 'compare', over: 'latest', metricKeys: ['gross_npa', 'net_npa', 'provision_coverage', 'credit_cost'] }) },
      { label: 'Lending margin', hint: 'Net interest margin', operations: add({ type: 'chart', kind: one ? 'line' : 'rank', metricKeys: ['nim'] }) },
    ] satisfies Starter[] : []),
    one ? { label: 'Sales and profit', hint: 'Bars, year by year', operations: add({ type: 'chart', kind: 'bars', metricKeys: ['revenue', 'net_income'] }) } : { label: 'Sales growth', hint: 'Year by year', operations: add({ type: 'chart', kind: 'line', metricKeys: ['revenue_growth_yoy'] }) },
    { label: 'Margins', hint: 'What is left from each sale', operations: add({ type: 'chart', kind: 'line', metricKeys: one && general ? ['gross_margin', 'operating_margin', 'net_margin'] : [general ? 'operating_margin' : 'net_margin'] }) },
    ...each.flatMap((c): Starter[] => [
      ...(c.entityType === 'GENERAL' ? [{ label: 'Where the money went', hint: `${c.short}, from sales to profit`, operations: add({ type: 'moneyFlow', companyId: c.id }) }] : []),
      { label: 'The accounts', hint: `${c.short}, as filed`, operations: add({ type: 'statements', companyId: c.id, statement: 'income' }) },
      { label: 'Share price', hint: `${c.short}, by TradingView`, operations: add({ type: 'price', companyId: c.id }) },
    ]),
    ...each.flatMap((c): Starter[] => [{ label: 'What if', hint: `${c.short}, with your own assumptions`, operations: add({ type: 'scenario', companyId: c.id, years: SCENARIO_YEARS.usual, assumptions: {} }) }]),
    { label: 'Accounting checks', hint: 'What deserves a closer look', operations: add({ type: 'redFlags' }) },
  ];
  const known = new Map(companies.map((c) => [c.id, c]));
  return all.filter((s) => applyOperations(board, s.operations, known).ok);
}
