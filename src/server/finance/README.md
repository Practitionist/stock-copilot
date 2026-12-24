# Finance engine

Pure functions: no I/O, no environment, no clock, no randomness. The same input always gives the same output. Import only from `index.ts`.

```ts
import { financeEngine, checkPeriodSequence, detectRestatements } from '@/server/finance';
```

## Rules

- **Missing means missing.** A value is either computed from every item it needs, or `null` with the gaps listed in `missing`. Nothing is estimated or clamped. `prior.x` is the item a year earlier, `3y-ago.x` three years earlier. A base that makes a ratio meaningless (zero or negative equity, a loss) is listed as, for example, `shareholdersEquity above zero`.
- **Derived totals.** Four totals are worked out when not reported, because they are definitions: gross profit = revenue - cost, cost = revenue - gross profit, EBITDA = EBIT + depreciation, net interest income = interest income - interest expense.
- **Basis.** One basis is used per series. Consolidated wins unless standalone is more than one reporting cycle newer. The two are never mixed.
- **Annual rows** use the year's figures. **Quarterly rows** use the quarter itself for amounts, margins and growth (against the same quarter last year), closing balances for balance ratios, and the trailing four quarters for everything described below as 12-month: returns, days, cover, cash conversion, scores, CAGR and valuation. Quarterly input must be single quarters, not year-to-date totals.
- **Averages** are the mean of the closing balance and the balance a year earlier. Without the earlier one the metric is unavailable.
- **Comparability.** Dates may differ by up to 10 days (52/53-week years). A missing period, an annual statement that does not cover 12 months, a currency change or a unit-scale jump stops the comparison and says why.
- **Price.** Only one close is known, so valuation metrics exist for the newest period only. The close must be at most 31 days before or 550 days after the period end, in the statement currency. A split between the two dates cannot be seen from the inputs.
- **Versions.** If a period is supplied more than once, the last one supplied is used.
- **Rounding.** Money is summed with decimal.js and kept to 2 decimals. Everything else is kept to 12 significant digits. DCF values are kept to 2 decimals. Display rounding belongs to the caller. Percent metrics are 23.4 for 23.4%.

## Metrics

"General" excludes banks, NBFCs and insurers, where the metric returns `NOT_APPLICABLE`.

| Key | Version | Formula | Inputs | Applies to | Source |
| --- | --- | --- | --- | --- | --- |
| `revenue` | `revenue@1` | Reported | revenue | All | Statement |
| `net_income` | `net-income@1` | Reported | netIncome | All | Statement |
| `revenue_growth_yoy` | `yoy@1` | (now - year ago) / year ago. Year ago must be above zero | revenue | All | Standard |
| `profit_growth_yoy` | `yoy@1` | As above. Below -100% means a profit became a loss | netIncome | All | Standard |
| `revenue_cagr_3y` | `cagr@1` | (now / 3 years ago)^(1/3) - 1 | revenue | All | Standard |
| `revenue_cagr_5y` | `cagr@1` | (now / 5 years ago)^(1/5) - 1 | revenue | All | Standard |
| `profit_cagr_3y` | `cagr@1` | (now / 3 years ago)^(1/3) - 1. Undefined if either end is a loss | netIncome | All | Standard |
| `gross_margin` | `margin@1` | Gross profit / revenue | grossProfit, revenue | General | Standard |
| `operating_margin` | `margin@1` | EBIT / revenue (after depreciation) | ebit, revenue | General | Standard |
| `net_margin` | `margin@1` | Net profit / revenue | netIncome, revenue | All | Standard |
| `roce` | `roce-avg@1` | EBIT / average (total assets - current liabilities) | ebit, totalAssets, currentLiabilities | General | Standard |
| `roe` | `roe-avg@1` | Net profit / average equity | netIncome, shareholdersEquity | All | Standard |
| `roic` | `roic-avg@1` | EBIT x (1 - tax / pre-tax profit) / average (debt + equity - cash) | ebit, taxExpense, pretaxIncome, totalDebt, shareholdersEquity, cashAndEquivalents | General | Standard |
| `roa` | `roa-avg@1` | Net profit / average total assets | netIncome, totalAssets | All | Standard |
| `ocf` | `ocf@1` | Reported | operatingCashFlow | General | Statement |
| `fcf` | `fcf@1` | Cash from operations - capital expenditure (either sign accepted) | operatingCashFlow, capex | General | Standard |
| `ocf_to_ebitda` | `ocf-ebitda@1` | Cash from operations / EBITDA | operatingCashFlow, ebitda | General | Standard |
| `ocf_to_net_income` | `ocf-profit@1` | Cash from operations / net profit | operatingCashFlow, netIncome | General | Standard |
| `receivable_days` | `days-avg@1` | 365 x average receivables / revenue | receivables, revenue | General | Standard |
| `inventory_days` | `days-avg@1` | 365 x average inventory / cost of revenue | inventory, costOfRevenue | General | Standard |
| `debt_to_equity` | `debt-equity@1` | Total debt / equity | totalDebt, shareholdersEquity | General | Standard |
| `interest_cover` | `interest-cover@1` | EBIT / interest expense. Undefined with no interest | ebit, interestExpense | General | Standard |
| `current_ratio` | `current-ratio@1` | Current assets / current liabilities | currentAssets, currentLiabilities | General | Standard |
| `market_cap` | `market-cap@1` | Latest close x shares outstanding | price, sharesOutstanding | All | Standard |
| `pe` | `pe@1` | Market value / 12-month net profit | price, sharesOutstanding, netIncome | All | Standard |
| `pb` | `pb@1` | Market value / equity | price, sharesOutstanding, shareholdersEquity | All | Standard |
| `fcf_yield` | `fcf-yield@1` | 12-month free cash flow / market value | price, sharesOutstanding, operatingCashFlow, capex | General | Standard |
| `implied_fcf_growth` | `reverse-dcf@2` | Growth at which 10 years of free cash flow plus a terminal value equal market value | price, sharesOutstanding, operatingCashFlow, capex | General | Mauboussin and Rappaport (2001) |
| `beneish_m` | `beneish-8var@1` | -4.84 + 0.920 DSRI + 0.528 GMI + 0.404 AQI + 0.892 SGI + 0.115 DEPI - 0.172 SGAI + 4.679 TATA - 0.327 LVGI | revenue, grossProfit, receivables, currentAssets, ppeNet, totalAssets, depreciation, sga, currentLiabilities, longTermDebt, netIncome, operatingCashFlow; securities if reported in both years | General | Beneish (1999), Financial Analysts Journal 55(5) |
| `piotroski_f` | `piotroski@2` | Nine yes/no checks | netIncome, operatingCashFlow, totalAssets, longTermDebt, currentAssets, currentLiabilities, sharesOutstanding, revenue, grossProfit | General | Piotroski (2000), Journal of Accounting Research 38 |
| `altman_z` | `altman@2:z-double-prime` | 6.56 X1 + 3.26 X2 + 6.72 X3 + 1.05 X4 | currentAssets, currentLiabilities, retainedEarnings, ebit, totalAssets, totalLiabilities, shareholdersEquity | General | Altman (1968, 2000), Z'' |
| `accruals_ratio` | `accruals-avg@1` | (Net profit - cash from operations) / average total assets | netIncome, operatingCashFlow, totalAssets | General | Sloan (1996), cash-flow form |
| `nim` | `nim@1` | 12-month net interest income / average earning assets | netInterestIncome, averageEarningAssets | Bank, NBFC | Standard |
| `gross_npa` | `npa@1` | Gross bad loans / gross loans | grossNpaAmount, grossAdvances | Bank, NBFC | RBI convention |
| `net_npa` | `npa@1` | Net bad loans / net loans | netNpaAmount, netAdvances | Bank, NBFC | RBI convention |
| `provision_coverage` | `pcr@1` | (Gross - net bad loans) / gross bad loans, without technical write-offs | grossNpaAmount, netNpaAmount | Bank, NBFC | RBI convention |
| `capital_adequacy` | `crar@1` | Total capital / risk-weighted assets | totalCapital, riskWeightedAssets | Bank, NBFC | Basel |
| `casa` | `casa@1` | Current and savings deposits / deposits | casaDeposits, deposits | Bank | Standard |
| `cost_of_funds` | `cost-of-funds@1` | 12-month interest expense / average (deposits + borrowings). An NBFC with no deposits in either year uses borrowings | interestExpense, deposits, borrowings | Bank, NBFC | Standard |
| `credit_cost` | `credit-cost@1` | 12-month provisions charged / average gross loans | provisions, grossAdvances | Bank, NBFC | Standard |
| `promoter_holding` | `shareholding@1` | Reported | shareholding filing | All | Filing |
| `promoter_pledge` | `shareholding@1` | Reported, as a share of the promoter holding | shareholding filing | All | Filing |

Notes on judgement calls:

- **Implied growth** uses a cost of equity and long-run growth we chose: INR 12% and 5%, USD 9% and 2.5% (`valuation/assumptions.ts`). The pair is written into each value's formula version. Other currencies return no value.
- **Beneish** measures accruals as net profit minus cash from operations. The 1999 paper used balance-sheet changes. The -1.78 cut-off was estimated on US companies from 1982 to 1988.
- **Altman** uses Z'' for every company: it suits service businesses and needs no share price, so past years can be compared. Zones: above 2.60, 1.10 to 2.60, below 1.10. These are not the 1968 zones of 2.99 and 1.81.
- **Piotroski** needs total assets from two years earlier. Without them year-end assets are used and the version says `(year-end assets)`. A bonus issue or split counts as shares issued unless share counts are adjusted.
- **`provisions`** must be the charge in the profit and loss account, not the balance-sheet stock.

## Integrity checks

`checkIntegrity(items)` looks inside one statement. Items not reported are skipped.

| Rule | Tolerance |
| --- | --- |
| Assets = liabilities + equity + minority interest (also accepted if equity already includes it) | 1% of assets |
| Gross profit = revenue - cost; net interest income = interest income - interest expense | 1% of the larger input |
| Net within gross bad loans, bad loans within loans, CASA within deposits, current within total, long-term within total debt, EBIT within EBITDA | 0.5% |
| Amounts that cannot be negative; zero assets or shares; non-finite numbers | None |

`checkPeriodSequence(periods)` compares neighbours: unit-scale jumps (at least 3 items and 60% of them moving about 100, 1 lakh or 1 crore times), currency changes and fiscal-year changes.

## Red flags

`detectRedFlags` reads computed metrics. Only current readings count (within 380 days of the newest metric). Thresholds are in `RED_FLAG_THRESHOLDS`; except for the Beneish and Altman cut-offs they are our own judgement and have not been backtested.

| Flag | Applies to | Watch | Serious |
| --- | --- | --- | --- |
| Cash behind profit, three-year totals | General | below 70% | below 40% |
| Receivable or inventory days, one year | General | up 20% and 5 days | |
| Beneish | General | above -1.78 | |
| Altman Z'' | General | below 1.10 | |
| Interest cover | General | down 30% to below 4 | below 1.5 |
| Promoter pledge | All | 25%, or up 5 points in a year | 50% |
| Gross bad loans, one year | Bank, NBFC | up 0.5 points and 15% | up 2 points |

`detectRestatements(periods)` needs the statements, because metrics keep one value per period. It reports a main figure changed by 1% or more between versions (information only).

## Valuation

- `dcf`: free cash flow grows at a fixed rate, then a terminal value; less net debt; per share. The grid moves growth by 2 and 4 points and the discount rate by 1 and 2. Cells that break a limit are left out. The result can be negative when debt exceeds the value of the cash flows. Limits are in `DCF_LIMITS`.
- `ownHistoryPosition`, `peerPosition`, `percentileRank`: where a figure sits in a range, with ties counted as half. At least 5 observations. The text gives a place, never a verdict.

## Calculations for the copilot

`calculations` lists the names and arguments. `calculate` returns `null` for an unknown name, a missing argument or an undefined answer.

## `core/`

Tested textbook functions. They return fractions, not percentages, and take the older `StatementPeriod` shape; `Calc.statement` in `metrics/calc.ts` is the adapter. Price indicators follow Wilder (1978) and TradingView's definitions. Trend direction is `up` or `down`.
