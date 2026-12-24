import type { Answer, InstrumentRef, StatementLines } from '../../../contracts/index.ts';
import type { AiDeps } from '../types.ts';
import { displayValue, periodLabel } from './format.ts';
import type { EvidenceLedger, FactInput } from './ledger.ts';
import { safeLabel } from './untrusted.ts';

/** Money the lender owes, or a ratio that compares it. Its customers ("borrowers") and "bad debts" are its loans, which is another question. */
const OWED = /(?<!\bbad )\bdebts?\b|\bborrow(?:s|ed|ings?)?\b|\bleveraged?\b|\bkarz[ae]?\b|\binterest\s+cover\w*\b|\bcurrent\s+ratio\b/i;
export const asksWhatLenderOwes = (question: string, entityType: InstrumentRef['entityType']): boolean => (entityType === 'BANK' || entityType === 'NBFC') && OWED.test(question);

const WHY = {
  BANK: 'Debt ratios are not a useful measure for a bank. Taking in deposits and lending the money on is its business, so its debt is large beside its own money by design, and a high debt to equity does not show trouble. These figures say more: what it owes, and how much of what it owns is paid for with shareholders’ money, which takes the first loss.',
  NBFC: 'Debt ratios are not a useful measure for a lender. Borrowing money and lending it on is its business, so its debt is large beside its own money by design, and a high debt to equity does not show trouble. These figures say more: what it owes, and how much of what it owns is paid for with shareholders’ money, which takes the first loss.',
} as const;

/** What a lender owes, in place of the debt ratios it has no use for. Equity to assets comes from the finance engine. */
export async function lenderDebt(instrument: InstrumentRef, periods: number, { deps, ledger }: { deps: AiDeps; ledger: EvidenceLedger }): Promise<{ sections: Answer['sections']; gaps: string[] }> {
  const lines = await deps.market.getStatementLines(instrument.id, { periodType: 'ANNUAL', limit: periods });
  const name = safeLabel(instrument.name, 60);
  const add = (l: StatementLines, what: string, input: Pick<FactInput, 'value' | 'unit' | 'formulaVersion'>) => {
    const currency = l.currency === 'INR' || l.currency === 'USD' ? l.currency : undefined;
    // An amount we cannot label with its currency is worse than none.
    if (input.value === null || (input.unit === 'currency' && !currency)) return [];
    const fact = ledger.addFact({
      ...input, dedupe: `${instrument.id}:${what}:${l.periodEnd}`, label: `${name}: ${what}, ${periodLabel(l.periodType, l.periodEnd)}`, currency: input.unit === 'currency' ? currency : undefined,
      provenance: l.provenance, periodEnd: l.periodEnd, about: { periodType: l.periodType, company: { id: instrument.id, name, country: instrument.country }, derived: input.formulaVersion !== null },
    });
    return [{ text: `${fact.label}: ${displayValue(fact.value, fact.unit, fact.currency)}`, citationIds: [fact.id] }];
  };
  const amount = (what: string, key: 'borrowings' | 'deposits') => ({ what, blocks: lines.flatMap((l) => add(l, what, { value: l.values[key], unit: 'currency', formulaVersion: null })) });
  const rows = [
    amount('Borrowings', 'borrowings'),
    ...(instrument.entityType === 'BANK' ? [amount('Deposits', 'deposits')] : []),
    { what: 'Equity to assets', blocks: lines.flatMap((l) => {
      const { shareholdersEquity: part, totalAssets: whole } = l.values;
      const share = part === null || whole === null ? null : deps.finance.calculate('percentage_share', { part, whole });
      return add(l, 'Equity to assets', { value: share?.value ?? null, unit: 'percent', formulaVersion: share?.formulaVersion ?? null });
    }) },
  ];
  const blocks = rows.flatMap((r) => r.blocks), missing = rows.filter((r) => r.blocks.length === 0).map((r) => r.what);
  return {
    sections: [{ title: `Why debt ratios do not fit ${name}`, blocks: [{ text: WHY[instrument.entityType === 'BANK' ? 'BANK' : 'NBFC'], citationIds: [] }] }, ...(blocks.length ? [{ title: `What it owes: ${name}`, blocks }] : [])],
    gaps: missing.length ? [`Not available for ${name}: ${missing.join(', ')}.`] : [],
  };
}
