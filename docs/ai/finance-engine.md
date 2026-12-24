# Finance engine

The part that does the maths. It is in `src/server/finance`, and it is pure code: the same input always gives the same output. Decision record: [ADR-0007](../adr/ADR-0007-finance-engine-and-metric-registry.md).

```mermaid
flowchart LR
  A["Statement<br/>as reported"] --> B["Normalise<br/>units, period, basis"]
  B --> C["Integrity checks<br/>does it add up?"]
  C --> D["Metric registry<br/>formula, version, inputs"]
  D --> E{"Applies to this<br/>kind of company?"}
  E -->|no| F["Not applicable"]
  E -->|yes| G{"All inputs<br/>present?"}
  G -->|no| H["Insufficient data<br/>plus what is missing"]
  G -->|yes| I["Value with lineage"]
```

## Rules

1. **A value is complete or it is null.** If one input is missing, the result is null, with a list of what is missing. Nothing is estimated, clamped or filled in.
2. **A closed list of metrics.** `METRICS` in `src/contracts/metrics.ts` has all 42. The screener, thesis claims and AI tools can use only these keys.
3. **Every formula has a version.** Changing a formula means a new version. Stored values say which version made them.
4. **Every value has lineage:** the statement ids and line items it used.
5. **Meaningless ratios are refused.** Return on negative equity or growth from a loss gives "not available", not a misleading number.
6. **One basis per series.** Consolidated accounts are preferred. Consolidated and standalone are never mixed.
7. **Percentages are stored as 23.4 for 23.4%.**

## Reading the table

- **12-month** means the year for annual rows, and the last four quarters added up for quarterly rows.
- **Average** means the mean of the closing balance and the one a year earlier. Without the earlier one, there is no value.
- Year-on-year growth compares a quarter with the same quarter last year.
- Four totals are worked out when a company does not report them, because they are definitions: gross profit, cost of revenue, EBITDA and net interest income.
- Names in `code` are normalised line items from the contract.
- **General** means not a bank, NBFC or insurer. For the others the metric reads "not applicable".

## Formula catalogue

Taken from the registry in the code on 24 December 2026.

### Growth

| Key | Name | Formula | Inputs | Applies to | Version |
| --- | --- | --- | --- | --- | --- |
| `revenue` | Revenue | Reported revenue for the period | `revenue` | All | `revenue@1` |
| `net_income` | Net profit | Reported net profit for the period | `netIncome` | All | `net-income@1` |
| `revenue_growth_yoy` | Revenue growth (YoY) | (revenue - same period last year) / same period last year | `revenue` | All | `yoy@1` |
| `profit_growth_yoy` | Profit growth (YoY) | (net profit - same period last year) / same period last year | `netIncome` | All | `yoy@1` |
| `revenue_cagr_3y` | Revenue growth (3-yr a year) | (revenue / revenue 3 years ago)^(1/3) - 1 | `revenue` | All | `cagr@1` |
| `revenue_cagr_5y` | Revenue growth (5-yr a year) | (revenue / revenue 5 years ago)^(1/5) - 1 | `revenue` | All | `cagr@1` |
| `profit_cagr_3y` | Profit growth (3-yr a year) | (net profit / net profit 3 years ago)^(1/3) - 1 | `netIncome` | All | `cagr@1` |

### Profitability

| Key | Name | Formula | Inputs | Applies to | Version |
| --- | --- | --- | --- | --- | --- |
| `gross_margin` | Gross margin | gross profit / revenue | `grossProfit`, `revenue` | General | `margin@1` |
| `operating_margin` | Operating margin (EBIT) | EBIT / revenue | `ebit`, `revenue` | General | `margin@1` |
| `net_margin` | Net margin | net profit / revenue | `netIncome`, `revenue` | All | `margin@1` |
| `roce` | ROCE | EBIT / average (total assets - current liabilities) | `ebit`, `totalAssets`, `currentLiabilities` | General | `roce-avg@1` |
| `roe` | ROE | net profit / average shareholders’ equity | `netIncome`, `shareholdersEquity` | All | `roe-avg@1` |
| `roic` | ROIC | EBIT x (1 - tax / pre-tax profit) / average (total debt + equity - cash) | `ebit`, `taxExpense`, `pretaxIncome`, `totalDebt`, `shareholdersEquity`, `cashAndEquivalents` | General | `roic-avg@1` |
| `roa` | ROA | net profit / average total assets | `netIncome`, `totalAssets` | All | `roa-avg@1` |

### Cash

| Key | Name | Formula | Inputs | Applies to | Version |
| --- | --- | --- | --- | --- | --- |
| `ocf` | Cash from operations | Reported cash from operations for the period | `operatingCashFlow` | General | `ocf@1` |
| `fcf` | Free cash flow | cash from operations - capital expenditure | `operatingCashFlow`, `capex` | General | `fcf@1` |
| `ocf_to_ebitda` | Cash conversion | cash from operations / EBITDA | `operatingCashFlow`, `ebitda` | General | `ocf-ebitda@1` |
| `ocf_to_net_income` | Cash vs profit | cash from operations / net profit | `operatingCashFlow`, `netIncome` | General | `ocf-profit@1` |
| `receivable_days` | Receivable days | 365 x average receivables / revenue | `receivables`, `revenue` | General | `days-avg@1` |
| `inventory_days` | Inventory days | 365 x average inventory / cost of revenue | `inventory`, `costOfRevenue` | General | `days-avg@1` |

### Balance sheet

| Key | Name | Formula | Inputs | Applies to | Version |
| --- | --- | --- | --- | --- | --- |
| `debt_to_equity` | Debt to equity | total debt / shareholders’ equity | `totalDebt`, `shareholdersEquity` | General | `debt-equity@1` |
| `interest_cover` | Interest cover | EBIT / interest expense | `ebit`, `interestExpense` | General | `interest-cover@1` |
| `current_ratio` | Current ratio | current assets / current liabilities | `currentAssets`, `currentLiabilities` | General | `current-ratio@1` |

### Valuation

| Key | Name | Formula | Inputs | Applies to | Version |
| --- | --- | --- | --- | --- | --- |
| `market_cap` | Market value | latest close x shares outstanding | `sharesOutstanding`, latest close | All | `market-cap@1` |
| `pe` | P/E | market value / 12-month net profit | `sharesOutstanding`, `netIncome`, latest close | All | `pe@1` |
| `pb` | P/B | market value / shareholders’ equity | `sharesOutstanding`, `shareholdersEquity`, latest close | All | `pb@1` |
| `fcf_yield` | Free cash flow yield | 12-month free cash flow / market value | `sharesOutstanding`, `operatingCashFlow`, `capex`, latest close | General | `fcf-yield@1` |
| `implied_fcf_growth` | Growth already in the price | growth g for which the present value of 10 years of free cash flow plus a terminal value equals market value | `sharesOutstanding`, `operatingCashFlow`, `capex`, latest close | General | `reverse-dcf@2` |

### Forensic

| Key | Name | Formula | Inputs | Applies to | Version |
| --- | --- | --- | --- | --- | --- |
| `beneish_m` | Beneish M-Score | -4.84 + 0.920 DSRI + 0.528 GMI + 0.404 AQI + 0.892 SGI + 0.115 DEPI - 0.172 SGAI + 4.679 TATA - 0.327 LVGI | `revenue`, `grossProfit`, `receivables`, `currentAssets`, `ppeNet`, `totalAssets`, `depreciation`, `sga`, `currentLiabilities`, `longTermDebt`, `netIncome`, `operatingCashFlow` | General | `beneish-8var@1` |
| `piotroski_f` | Piotroski F-Score | one point for each of nine checks passed | `netIncome`, `operatingCashFlow`, `totalAssets`, `longTermDebt`, `currentAssets`, `currentLiabilities`, `sharesOutstanding`, `revenue`, `grossProfit` | General | `piotroski@2` |
| `altman_z` | Altman Z″ | 6.56 X1 + 3.26 X2 + 6.72 X3 + 1.05 X4 | `currentAssets`, `currentLiabilities`, `retainedEarnings`, `ebit`, `totalAssets`, `totalLiabilities`, `shareholdersEquity` | General | `altman@2:z-double-prime` |
| `accruals_ratio` | Accruals ratio | (net profit - cash from operations) / average total assets | `netIncome`, `operatingCashFlow`, `totalAssets` | General | `accruals-avg@1` |

### Lenders

| Key | Name | Formula | Inputs | Applies to | Version |
| --- | --- | --- | --- | --- | --- |
| `nim` | Net interest margin | 12-month net interest income / average earning assets | `netInterestIncome`, `averageEarningAssets` | Bank, NBFC | `nim@1` |
| `gross_npa` | Gross bad loans | gross bad loans / gross loans | `grossNpaAmount`, `grossAdvances` | Bank, NBFC | `npa@1` |
| `net_npa` | Net bad loans | net bad loans / net loans | `netNpaAmount`, `netAdvances` | Bank, NBFC | `npa@1` |
| `provision_coverage` | Provision coverage | (gross bad loans - net bad loans) / gross bad loans | `grossNpaAmount`, `netNpaAmount` | Bank, NBFC | `pcr@1` |
| `capital_adequacy` | Capital adequacy | total regulatory capital / risk-weighted assets | `totalCapital`, `riskWeightedAssets` | Bank, NBFC | `crar@1` |
| `casa` | CASA ratio | current and savings deposits / total deposits | `casaDeposits`, `deposits` | Bank | `casa@1` |
| `cost_of_funds` | Cost of funds | 12-month interest expense / average (deposits + borrowings) | `interestExpense`, `deposits`, `borrowings` | Bank, NBFC | `cost-of-funds@1` |
| `credit_cost` | Credit cost | 12-month provisions charged / average gross loans | `provisions`, `grossAdvances` | Bank, NBFC | `credit-cost@1` |

### Ownership

| Key | Name | Formula | Inputs | Applies to | Version |
| --- | --- | --- | --- | --- | --- |
| `promoter_holding` | Promoter holding | Reported promoter share of the company | Shareholding filing | All | `shareholding@1` |
| `promoter_pledge` | Promoter pledge | Reported pledged share of the promoter holding | Shareholding filing | All | `shareholding@1` |


## Notes on the forensic scores

These are **statistical screens**. A bad score means "look closer". It does not mean a company did something wrong.

**Beneish M-Score.** Eight ratios compare this year with last year:

| Part | Asks |
| --- | --- |
| DSRI | Are customers taking longer to pay, compared with sales? |
| GMI | Is the gross margin getting worse? |
| AQI | Is more of the balance sheet hard to value? |
| SGI | Are sales growing fast? |
| DEPI | Has depreciation slowed down? |
| SGAI | Are overheads rising against sales? |
| TATA | How much profit has not turned into cash? |
| LVGI | Is debt rising? |

Above **-1.78** is a flag. Some sources use -2.22, which belongs to a different, five-part version. Source: Beneish (1999), Financial Analysts Journal 55(5).

**Piotroski F-Score.** One point for each check passed, 0 to 9: positive return on assets, positive operating cash flow, return on assets improved, cash flow higher than profit, long-term debt fell against assets, current ratio improved, no new shares, gross margin improved, asset turnover improved. Source: Piotroski (2000), Journal of Accounting Research 38.

**Altman Z.** We use the Z'' version, which suits service companies as well as manufacturers and needs no share price. X1 is working capital, X2 retained earnings and X3 EBIT, each divided by total assets. X4 is book equity divided by total liabilities. Above 2.60 is the safe zone, below 1.10 is distress. Source: Altman (1968, 2000).

**None of the three applies to lenders.** Debt is a bank's raw material, so the formulas give nonsense.

## Growth already in the price

`implied_fcf_growth` turns a valuation around. Instead of guessing the future, it asks what yearly growth in free cash flow over ten years would justify today's price.

It needs two assumptions, which are **our judgement and not data**:

| Currency | Discount rate | Long-run growth |
| --- | --- | --- |
| INR | 12% | 5% |
| USD | 9% | 2.5% |

They are stored in the formula version of every value and must be shown to the user. The method discounts cash flow to shareholders against market value.

## What-if scenarios

`src/server/finance/scenario.ts` (`scenario@1`) starts from the last full year of accounts and applies one set of assumptions to 1 to 5 years ahead. The board shows two cases: "Carry on as now" and the person's own.

| Kind | Assumptions | Results |
| --- | --- | --- |
| Company | Revenue growth, operating margin, tax rate, capital spending, working capital, other income, depreciation | Revenue, operating profit, net profit, free cash flow, margins |
| Bank or lender | Loan growth, margin on loans, credit cost, cost to income, fees, tax rate | Income, profit before bad loans, net profit, net margin |
| Insurer | Not supported yet | |

- "Carry on as now" uses the ratios of the last year and the average growth of the last three. Growth is never measured across a merger or a change of definition: it starts after it, and the block says so. Mergers are listed by hand in `src/server/market/providers/sec/india.ts`. A ratio outside the limits is left out with a reason, never cut to fit.
- Ratios are rounded to two decimals before use, so the sums can be repeated from what is on the screen.
- A missing line leaves out only the results that need it. The person can type a figure in its place.
- Working capital counts unpaid customer bills and stock. We do not hold what companies owe their suppliers.
- **No share price, value or upside, and no opinion on which case is likely.** The block stores the assumptions only.

## Valuation workbench

The user sets growth, discount rate, years and long-run growth. The engine returns a value per share and a grid that shows how much it moves when growth and the discount rate change.

- Method: the present value of free cash flow plus a terminal value, less net debt, divided by shares.
- It refuses inputs that make no sense, such as a discount rate below long-run growth, or negative free cash flow.
- **It is the user's own scenario.** The screen shows a range. It never says "target price", "fair value" or "upside".

The engine can also say where a figure sits among the company's own past or its peers, such as "in the top quarter of its own 10 past readings". It needs at least 5 readings and does not say whether that is good or bad.

## Red flags

| Flag | Shown when | For |
| --- | --- | --- |
| Cash has lagged profit | Three-year cash from operations is under 70% of three-year profit. Serious under 40% | General |
| Customer dues growing faster than sales | Receivable days up at least 20% and 5 days in a year | General |
| Stock growing faster than sales | Inventory days up at least 20% and 5 days in a year | General |
| Beneish above its cut-off | Above -1.78 | General |
| Altman in its lowest zone | Below 1.10 | General |
| Interest cover low or falling | Below 1.5 times is serious. Watch if it falls 30% to below 4 times | General |
| Promoter pledge | 25% or more, or up 5 points in a year. Serious at 50% | All |
| Bad loans rising | Up 0.5 points and 15% in a year. Serious at 2 points | Lenders |
| Earlier figures changed | A main figure was restated by 1% or more | All |

Each flag says what it means, when it is shown, and an ordinary reason it might happen. Apart from Beneish and Altman, the limits are house choices.

## Integrity checks

Before computing, each statement is checked. Failures are stored and shown, and are never silently fixed.

- Assets equal liabilities plus equity, within 1%.
- Gross profit and net interest income match their parts.
- A part is not larger than its whole, such as net bad loans against gross.
- No impossible signs, such as negative total assets.
- Between periods: a jump of about 100, 1 lakh or 1 crore times, which suggests a unit mix-up, a currency change, or a year that is not 12 months. Comparisons across such a break are refused.

## Calculations the AI can ask for

The `calculate` tool offers: `growth_pct`, `cagr_pct`, `percentage_point_change`, `ratio`, `percentage_share`, `difference`, `sum`, `average`, `per_share`, `days_outstanding`, `cash_cycle_days`, `convert_currency`, `to_lakh`, `to_crore`, `to_million` and `from_crore`. Each result is a new fact with its own id and version.

## Precision

Money is added with decimal arithmetic, so 0.1 + 0.2 is 0.3. Ratios keep 12 significant digits. Rounding for display happens on screen.

## Adding or changing a metric

1. Add the key to `METRICS` with a plain-English meaning and the kinds of company it fits.
2. Write the formula with a version and its source.
3. Add a worked example with a known answer, plus tests for a missing input, a zero base and a lender.
4. Update this page.
5. Recompute stored values. If a correction changes numbers users have seen, publish it on `/corrections`.

## Later

Backtesting, segment results, insurer-specific measures and a score that combines metrics (which sits behind the [regulatory switch](../adr/ADR-0004-regulatory-switch.md)).
