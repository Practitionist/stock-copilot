import type { Answer, InstrumentRef, StatementLines } from '../../../contracts/index.ts';
import { loanItem } from '../../../features/company/figures.ts';
import type { AiDeps } from '../types.ts';
import { displayValue, periodLabel } from './format.ts';
import type { EvidenceLedger, FactInput } from './ledger.ts';
import { safeLabel } from './untrusted.ts';

/** Money the lender owes, or a ratio that compares it. Its customers ("borrowers") and "bad debts" are its loans, which is another question. */
const OWED = /(?<!\b(?:bad|kharab|doob\w*|phans\w*) )\b(?:debts?|karz[ae]?)\b|\bborrow(?:s|ed|ings?)?\b|\bleveraged?\b|\binterest\s+cover\w*\b|\bcurrent\s+ratio\b/i;
export const asksWhatLenderOwes = (question: string, entityType: InstrumentRef['entityType']): boolean => (entityType === 'BANK' || entityType === 'NBFC') && OWED.test(question);

const WHY = {
  BANK: 'Debt ratios are not a useful measure for a bank. Taking in deposits and lending the money on is its business, so its debt is large beside its own money by design, and a high debt to equity does not show trouble. These figures say more: what it owes, and how much of what it owns is paid for with shareholders’ money, which takes the first loss.',
  NBFC: 'Debt ratios are not a useful measure for a lender. Borrowing money and lending it on is its business, so its debt is large beside its own money by design, and a high debt to equity does not show trouble. These figures say more: what it owes, and how much of what it owns is paid for with shareholders’ money, which takes the first loss.',
} as const;

type Known = ReturnType<EvidenceLedger['addFact']>;
/** What a lender owes and, with `loans`, what it has lent out, from its balance sheet, each year a fact of its own. Deposits are labelled as deposits, never as debt. Equity to assets comes from the finance engine. */
export async function fundingOf(instrument: InstrumentRef, periods: number, { deps, ledger }: { deps: Pick<AiDeps, 'market' | 'finance'>; ledger: EvidenceLedger }, { loans = false } = {}): Promise<{ what: string; facts: Known[] }[]> {
  const lines = await deps.market.getStatementLines(instrument.id, { periodType: 'ANNUAL', limit: periods });
  const name = safeLabel(instrument.name, 60);
  const add = (l: StatementLines, what: string, key: string, input: Pick<FactInput, 'value' | 'unit' | 'formulaVersion'>): Known[] => {
    const currency = l.currency === 'INR' || l.currency === 'USD' ? l.currency : undefined;
    // An amount we cannot label with its currency is worse than none. That we looked and have nothing is kept as well.
    const known = input.value !== null && (input.unit !== 'currency' || currency !== undefined);
    return [ledger.addFact({
      ...input, value: known ? input.value : null, reason: known ? null : 'Not in the accounts we have', dedupe: `${instrument.id}:${what}:${l.periodEnd}`, label: `${name}: ${what}, ${periodLabel(l.periodType, l.periodEnd)}`, currency: input.unit === 'currency' ? currency : undefined,
      provenance: l.provenance, periodEnd: l.periodEnd, about: { metricKeys: [key], periodType: l.periodType, company: { id: instrument.id, name, country: instrument.country } }, // a level of its year, also where it is worked out
    })];
  };
  const amount = (what: string, key: 'borrowings' | 'deposits' | 'grossAdvances' | 'netAdvances', name: string) => ({ what, facts: lines.flatMap((l) => add(l, what, name, { value: l.values[key] ?? null, unit: 'currency', formulaVersion: null })) });
  return [
    amount('Borrowings', 'borrowings', 'x:debt'),
    ...(instrument.entityType === 'BANK' ? [amount('Deposits', 'deposits', 'x:deposits')] : []),
    { what: 'Equity to assets', facts: lines.flatMap((l) => {
      const { shareholdersEquity: part, totalAssets: whole } = l.values;
      const share = part === null || whole === null ? null : deps.finance.calculate('percentage_share', { part, whole });
      return add(l, 'Equity to assets', 'x:equity_to_assets', { value: share?.value ?? null, unit: 'percent', formulaVersion: share?.formulaVersion ?? null });
    }) },
    // Most Indian balance sheets print loans only after the money set aside for bad ones.
    ...(loans ? [loanItem(lines) === 'grossAdvances' ? amount('Total loans', 'grossAdvances', 'x:loans') : amount('Loans (after money set aside for bad ones)', 'netAdvances', 'x:loans')] : []),
  ];
}
/** The same for an answer without a model, in place of the debt ratios a lender has no use for. */
export async function lenderDebt(instrument: InstrumentRef, periods: number, ctx: { deps: AiDeps; ledger: EvidenceLedger }): Promise<{ sections: Answer['sections']; gaps: string[] }> {
  const name = safeLabel(instrument.name, 60);
  const rows = (await fundingOf(instrument, periods, ctx)).map(({ what, facts }) => ({ what, blocks: facts.filter((f) => f.value !== null).map((f) => ({ text: `${f.label}: ${displayValue(f.value, f.unit, f.currency)}`, citationIds: [f.id] })) }));
  const blocks = rows.flatMap((r) => r.blocks), missing = rows.filter((r) => r.blocks.length === 0).map((r) => r.what);
  return {
    sections: [{ title: `Why debt ratios do not fit ${name}`, blocks: [{ text: WHY[instrument.entityType === 'BANK' ? 'BANK' : 'NBFC'], citationIds: [] }] }, ...(blocks.length ? [{ title: `What it owes: ${name}`, blocks }] : [])],
    gaps: missing.length ? [`Not available for ${name}: ${missing.join(', ')}.`] : [],
  };
}
