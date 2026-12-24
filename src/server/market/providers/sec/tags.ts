import type { LineItem } from '../../../../contracts/metrics.ts';

/**
 * How each of our line items is read from US GAAP tags (IFRS is further down). Rules are tried in order and the first one the
 * filing reports wins. A `sum` needs every tag in `all`; `plus` tags are added when reported.
 * Items with no rule are never filled: averageEarningAssets, bad loans, capital ratios and CASA are
 * reported by US banks under other definitions or only by segment, and are left as "not available".
 */
export type TagRule = string | { all: readonly string[]; plus?: readonly string[] }
  /** `tag` means the same as the tag `as`, but only in a filing that reports none of `unless` (for example no minority owners). */
  | { tag: string; unless: readonly string[]; as: string };
export interface ItemSpec { item: LineItem; kind: 'flow' | 'stock'; unit: 'money' | 'perShare' | 'shares'; rules: readonly TagRule[]; lendersOnly?: boolean; generalOnly?: boolean }

const flow = (item: LineItem, ...rules: TagRule[]): ItemSpec => ({ item, kind: 'flow', unit: 'money', rules });
const stock = (item: LineItem, ...rules: TagRule[]): ItemSpec => ({ item, kind: 'stock', unit: 'money', rules });

export const ITEM_SPECS: readonly ItemSpec[] = [
  // `Revenues` is the total when a company also reports the contract-only part, so it comes first.
  flow('revenue', 'Revenues', 'RevenuesNetOfInterestExpense', 'RevenueFromContractWithCustomerExcludingAssessedTax', 'RevenueFromContractWithCustomerIncludingAssessedTax', 'SalesRevenueNet', 'SalesRevenueGoodsNet'),
  flow('costOfRevenue', 'CostOfRevenue', 'CostOfGoodsAndServicesSold', 'CostOfGoodsSold'),
  flow('grossProfit', 'GrossProfit'),
  flow('sga', 'SellingGeneralAndAdministrativeExpense', { all: ['SellingAndMarketingExpense', 'GeneralAndAdministrativeExpense'] }),
  // The last fallback leaves amortisation out; some companies report the combined figure only under their own tag.
  flow('depreciation', 'DepreciationDepletionAndAmortization', 'DepreciationAmortizationAndAccretionNet', 'DepreciationAndAmortization', 'Depreciation'),
  { ...flow('ebit', 'OperatingIncomeLoss'), generalOnly: true },
  flow('interestExpense', 'InterestExpense', 'InterestExpenseOperating', 'InterestExpenseNonoperating', 'InterestExpenseDebt'),
  flow('taxExpense', 'IncomeTaxExpenseBenefit'),
  flow('pretaxIncome', 'IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest', 'IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments'),
  flow('netIncome', 'NetIncomeLoss', 'ProfitLoss'),
  { item: 'eps', kind: 'flow', unit: 'perShare', rules: ['EarningsPerShareDiluted', 'EarningsPerShareBasicAndDiluted'] },
  flow('operatingCashFlow', 'NetCashProvidedByUsedInOperatingActivities', 'NetCashProvidedByUsedInOperatingActivitiesContinuingOperations'),
  flow('capex', 'PaymentsToAcquirePropertyPlantAndEquipment', 'PaymentsToAcquireProductiveAssets'),
  stock('receivables', 'AccountsReceivableNetCurrent', 'ReceivablesNetCurrent'),
  stock('inventory', 'InventoryNet'),
  stock('currentAssets', 'AssetsCurrent'),
  stock('ppeNet', 'PropertyPlantAndEquipmentNet', 'PropertyPlantAndEquipmentAndFinanceLeaseRightOfUseAssetAfterAccumulatedDepreciationAndAmortization'),
  stock('securities', 'LongTermInvestments', 'MarketableSecuritiesNoncurrent'),
  stock('totalAssets', 'Assets'),
  stock('currentLiabilities', 'LiabilitiesCurrent'),
  stock('longTermDebt', 'LongTermDebtNoncurrent', 'LongTermDebtAndCapitalLeaseObligations'),
  // Needs both the long-term and the current part; a missing part leaves total debt empty rather than too low.
  stock('totalDebt',
    { all: ['LongTermDebtNoncurrent', 'DebtCurrent'] },
    { all: ['LongTermDebtNoncurrent', 'LongTermDebtCurrent'], plus: ['CommercialPaper', 'ShortTermBorrowings'] },
    { all: ['LongTermDebtAndCapitalLeaseObligations', 'LongTermDebtAndCapitalLeaseObligationsCurrent'], plus: ['CommercialPaper', 'ShortTermBorrowings'] },
    { all: ['LongTermDebt'], plus: ['CommercialPaper', 'ShortTermBorrowings'] }),
  stock('totalLiabilities', 'Liabilities'),
  stock('retainedEarnings', 'RetainedEarningsAccumulatedDeficit'),
  stock('shareholdersEquity', 'StockholdersEquity'),
  stock('minorityInterest', 'MinorityInterest'),
  stock('cashAndEquivalents', 'CashAndCashEquivalentsAtCarryingValue'),
  { ...stock('cashAndEquivalents', { all: ['CashAndDueFromBanks', 'InterestBearingDepositsInBanks'] }), lendersOnly: true },
  { item: 'sharesOutstanding', kind: 'stock', unit: 'shares', rules: ['CommonStockSharesOutstanding'] },
  { ...flow('interestIncome', 'InterestAndDividendIncomeOperating', 'InterestIncomeOperating'), lendersOnly: true },
  { ...flow('netInterestIncome', 'InterestIncomeExpenseNet'), lendersOnly: true },
  { ...flow('provisions', 'ProvisionForLoanLeaseAndOtherLosses', 'ProvisionForLoanAndLeaseLosses'), lendersOnly: true },
  { ...stock('grossAdvances', 'FinancingReceivableExcludingAccruedInterestBeforeAllowanceForCreditLoss', 'LoansAndLeasesReceivableNetOfDeferredIncome'), lendersOnly: true },
  { ...stock('netAdvances', 'FinancingReceivableExcludingAccruedInterestAfterAllowanceForCreditLoss', 'LoansAndLeasesReceivableNetReportedAmount'), lendersOnly: true },
  { ...stock('deposits', 'Deposits'), lendersOnly: true },
];

/**
 * US GAAP lines read only for Indian banks that file form 20-F, checked against HDFC Bank's report for the year to
 * March 2025. US banks use these tags for narrower or wider groups, so the rules must not be shared.
 */
export const INDIAN_BANK_SPECS: readonly ItemSpec[] = [
  { ...stock('grossAdvances', 'FinancingReceivableBeforeAllowanceForCreditLossAndFee', 'LoansAndLeasesReceivableNetOfDeferredIncome'), lendersOnly: true },
  // Loans 90 days past due. The report uses this amount for its own "gross non-performing loans" share.
  { ...stock('grossNpaAmount', 'FinancingReceivableRecordedInvestmentNonaccrualStatus'), lendersOnly: true },
  // Everything that is not a time deposit: savings accounts and accounts that pay no interest.
  { ...stock('casaDeposits', { all: ['DepositsSavingsDeposits', 'NoninterestBearingDepositLiabilities'] }), lendersOnly: true },
  { ...stock('borrowings', { all: ['ShortTermBorrowings', 'LongTermDebt', 'SecuritiesSoldUnderAgreementsToRepurchase'] }), lendersOnly: true },
];

/**
 * IFRS lines ("ifrs-full"), checked against the 20-F reports of Infosys, Wipro and Dr. Reddy's.
 * No per-share item and no share count: see the reason in india.ts.
 * Not read: capital spending under a company's own tag (Infosys since 2021), so its free cash flow stays empty.
 */
export const IFRS_SPECS: readonly ItemSpec[] = [
  flow('revenue', 'Revenue', 'RevenueFromContractsWithCustomers'),
  flow('costOfRevenue', 'CostOfSales'),
  flow('grossProfit', 'GrossProfit'),
  // Infosys calls the second part administrative, Wipro general and administrative.
  flow('sga', 'SellingGeneralAndAdministrativeExpense', { all: ['SalesAndMarketingExpense', 'AdministrativeExpense'] }, { all: ['SalesAndMarketingExpense', 'GeneralAndAdministrativeExpense'] }),
  flow('depreciation', 'DepreciationAndAmortisationExpense', 'AdjustmentsForDepreciationAndAmortisationExpense'),
  flow('ebit', 'ProfitLossFromOperatingActivities'),
  // The income-statement line. It includes interest on leases. `InterestExpense` is a narrower note, so it is not a fallback.
  flow('interestExpense', 'FinanceCosts'),
  flow('taxExpense', 'IncomeTaxExpenseContinuingOperations'),
  flow('pretaxIncome', 'ProfitLossBeforeTax'),
  flow('netIncome', 'ProfitLossAttributableToOwnersOfParent', 'ProfitLossAttributableToOrdinaryEquityHoldersOfParentEntity',
    { tag: 'ProfitLoss', unless: ['ProfitLossAttributableToNoncontrollingInterests'], as: 'ProfitLossAttributableToOwnersOfParent' }),
  flow('operatingCashFlow', 'CashFlowsFromUsedInOperatingActivities'),
  flow('capex', 'PurchaseOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities'),
  stock('receivables', 'CurrentTradeReceivables', 'TradeAndOtherCurrentReceivables', 'TradeReceivables'),
  stock('inventory', 'Inventories'),
  stock('currentAssets', 'CurrentAssets'),
  stock('ppeNet', 'PropertyPlantAndEquipment'),
  stock('totalAssets', 'Assets'),
  stock('currentLiabilities', 'CurrentLiabilities'),
  stock('longTermDebt', 'LongtermBorrowings'),
  // `Borrowings` is not used: Dr. Reddy's gives it for long-term loans only, Wipro for all loans.
  stock('totalDebt',
    { all: ['LongtermBorrowings', 'CurrentBorrowingsAndCurrentPortionOfNoncurrentBorrowings'] },
    { all: ['LongtermBorrowings', 'CurrentPortionOfLongtermBorrowings', 'ShorttermBorrowings'] }),
  stock('totalLiabilities', 'Liabilities'),
  stock('retainedEarnings', 'RetainedEarnings'),
  stock('shareholdersEquity', 'EquityAttributableToOwnersOfParent', { tag: 'Equity', unless: ['NoncontrollingInterests'], as: 'EquityAttributableToOwnersOfParent' }),
  stock('minorityInterest', 'NoncontrollingInterests'),
  stock('cashAndEquivalents', 'CashAndCashEquivalents'),
];

const ALL_SPECS = [...ITEM_SPECS, ...INDIAN_BANK_SPECS, ...IFRS_SPECS];
/** `CommercialPaper` is part of `ShortTermBorrowings` when both are reported. */
export const OVERLAPPING: Readonly<Record<string, string>> = { CommercialPaper: 'ShortTermBorrowings' };

export const ruleId = (rule: TagRule): string => (typeof rule === 'string' ? rule : 'tag' in rule ? rule.as : rule.all.join('+'));
const tagsOf = (rule: TagRule): readonly string[] => (typeof rule === 'string' ? [rule] : 'tag' in rule ? [rule.tag, ...rule.unless] : [...rule.all, ...(rule.plus ?? [])]);
export const RULE_TAGS: ReadonlySet<string> = new Set(ALL_SPECS.flatMap((s) => s.rules.flatMap(tagsOf)));
/** Tags that only add to a total when reported. */
export const OPTIONAL_PARTS: ReadonlySet<string> = new Set(ALL_SPECS.flatMap((s) => s.rules.flatMap((r) => (typeof r === 'object' && 'plus' in r ? (r.plus ?? []) : []))));
