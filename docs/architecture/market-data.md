# Market data

Decision record: [ADR-0002](../adr/ADR-0002-data-licensing-and-provider-port.md).

## The rule

**If we do not have the right to show it, it does not reach production.** This is enforced in code, not by memory.

## The licence gate

Each stored fact has a licence. `visibleLicences()` in `src/server/policy.ts` decides what each environment may show.

| Licence | Meaning | Tests | Development | Production |
| --- | --- | --- | --- | --- |
| `PUBLIC` | Government or public-domain source | Yes | Yes | Yes |
| `COMMERCIAL` | We have a signed licence | Yes | Yes | Yes |
| `USER` | One user's upload. Shown only to that user | Yes | Yes | Yes |
| `UNLICENSED` | No right to display | Yes | Yes | **No** |
| `TEST` | Made-up fixture rows | Yes | **No** | **No** |

The gate works twice. The router will not fetch from a provider whose licence is not allowed here. Reads filter by licence as well, so a row that got in by mistake still cannot be shown.

## The provider port

Every source sits behind one interface, `MarketDataProvider` in `src/server/market/providers/types.ts`. It has an id, a label, a licence, a readiness check and up to six capabilities:

| Capability | Gives |
| --- | --- |
| `profile` | Name, sector, entity type, description |
| `statements` | Versioned statements, and the filings they came from |
| `filings` | List of filings and their documents |
| `events` | Results dates, dividends, auditor and management changes |
| `shareholding` | Promoter, pledge, institutional and public holdings |
| `bars` | Daily prices |

`resolveProvider(capability, instrument)` in `providers/router.ts` returns the first provider that offers the capability, covers the company, has an allowed licence and is configured. Otherwise it returns a plain-English reason. That reason is what the user reads next to "Not available". See the [routing flowchart](../diagrams/flowcharts.md#provider-routing).

To add a vendor, write one adapter and add it to the registry. Nothing else changes.

## Sources

### SEC EDGAR (US)
- Company facts, submissions and filing documents from `data.sec.gov` and `www.sec.gov`.
- Licence `PUBLIC`.
- At most 8 requests a second per process. The SEC's limit is 10. Bulk jobs run one company at a time so that server instances do not add up past it.
- Only https to those two hosts is allowed, including after redirects. A 403 stops the job.
- `SEC_USER_AGENT` identifies us. The SEC asks for a company name and a contact address. Use a shared business mailbox, set in the environment. Never commit a person's email. With the default name, `data.sec.gov` (figures) answers. `www.sec.gov` (reports) has refused it with a 403 in the past, and answered it on 25 December 2026.

### Indian companies, from their own annual reports
`providers/annual-reports/figures.json` holds the yearly accounts of `NSE:WIPRO` and `NSE:HDFCBANK`, March 2021 to March 2026, from their annual reports for 2021-22 to 2025-26.

- **One basis for the whole series.** The group accounts under Indian rules. When they are loaded, accounts from any other source step down for every year (`replacesOthers`): they stay in the database as withdrawn and are not shown. Their older years, 2014 to 2020, came from US reports under other rules, so they are gone from the screens.
- **Each printed figure is kept once,** with its page. `into` says which of our lines it is added to or taken off. So operating profit is revenue less all costs but the finance costs, and total debt is long and short loans together. Nothing is estimated: a line the report does not print stays empty.
- **What that costs.** Wipro's Indian accounts list costs by kind. There is no cost of sales, so gross margin, inventory days and the Beneish score are not available. HDFC Bank prints no gross loans for the group, so there is no credit cost.
- **Each report gives two years.** The newer report counts, and the older version is kept, as for any restated figure.
- **Earnings per share** are kept only for years counted after the last bonus issue (Wipro 1:1 in December 2024, HDFC Bank 1:1 in August 2025). No share count is loaded.
- **HDFC Bank's revenue** is interest earned and other income, less interest paid. Since the merger it includes the premiums of a life insurer, whose payouts are costs. It is therefore much larger than under US rules (2,870 billion rupees against 2,190 billion for March 2025), and the page says why. The bank's ratios are for the bank alone, and these accounts for the group.
- **Checked twice** when it was made, 25 December 2026: every figure was searched on its page with a second PDF reader, and 40 picked at random were compared with a picture of the page. To add a year, do the same.
- `loadAnnualReports()` loads it in every seed, and the normal ingest finds it through the router. Profile, filings and events of these companies still come from the SEC.

### Indian companies, from their US annual reports
A few Indian companies also trade in the US and file a yearly report there (form 20-F). The SEC publishes those figures, so we can show them without a licence.

| Indian listing | Files as | Rulebook | Currency | Years held |
| --- | --- | --- | --- | --- |
| `NSE:INFY` | INFY | IFRS | US dollars only | March 2016 to March 2026 |
| `NSE:DRREDDY` | RDY | IFRS | Rupees | March 2016 to March 2026 |

- **The match is a reviewed table**, `providers/sec/india.ts`. Nothing is matched by name. Add a row only after comparing at least six lines for two years with the filed report. Wipro and HDFC Bank are in it too, for their filings.
- **ICICI Bank is left out.** It files a 20-F, but `companyfacts` answers 404 for it.
- **Figures sit on the Indian listing only.** The US-traded unit (`NYSE:HDB` and so on) points to it.
- **The source says so:** "Annual report filed in the US (Form 20-F), IFRS accounts". They can differ from the accounts published in India. The company page says this too.
- **Yearly only.** There are no quarterly figures in this source.
- **Nothing per share, and no share count.** One US unit can stand for several Indian shares.
- **One currency per company.** Rupees are used when the report gives them; the dollar translation beside them is ignored. Infosys gives only dollars. So every amount carries its own currency (`MetricPoint.currency`, `StatementLines.currency`). Always format with that one, never with the share's. The screener compares an amount only with accounts in the same currency, wherever the share trades: a dollar amount finds Infosys, a rupee amount names it as left out. Thesis limits on amounts are in the currency the company reports in.
- **A licensed Indian vendor comes first in the router.** Before switching one on, retire these rows, or the two sources would sit side by side.

**The newest report is read from its own file.** The reports for March 2026 were filed between May and July 2026, but on 25 December 2026 `companyfacts` still held only one fact from each. The same tagged figures are attached to each report, as an XBRL file on `www.sec.gov`. When `companyfacts` lacks the newest yearly report of an Indian company, ingest reads that file (`providers/sec/instance.ts`), only the facts about the whole company. If the SEC refuses it, the older years stay and the log says so. The two recorded files were compared with the statements in the reports: all 44 figures agree.

### Private sector banks, from their own annual reports
`providers/bank-reports/figures.json` holds ratios that seven banks print: gross and net NPA, net interest margin, provision coverage, capital adequacy, CASA, ROA and ROE, mostly for the years to March 2021 to March 2026. `loadBankReports()` loads it in every seed and marks the 20 listed private sector banks of the RBI's list (`PRIVATE_SECTOR_BANKS` in `small-list.ts`), which is the peer list the copilot uses.

- **One basis.** Indian rules, the bank alone. NPA ratios are the ones in the notes to the accounts, over advances. The net interest margin is the one in the notes, over average interest-earning assets, because banks quote headline margins on different bases (HDFC Bank's 3.34% is over all assets). The headline is kept in `also` and said beside the figure.
- **One series, one source.** `recomputeMetrics` drops everything it worked out for a measure that the bank states. HDFC Bank's gross NPA is therefore the 1.33% it prints for March 2025.
- **Marked as stated:** `formulaVersion` is `stated@1` and `MetricPoint.stated` holds the printed label and how it is measured. The newer report wins where two give a year.
- **Checked twice** when it was made, 25 December 2026: every figure was found in the text of the page and compared with a picture of it, and years found in two reports agreed. To add a year, do the same.
- **ICICI Bank** forbids automated reading of PDF files on its site (`robots.txt`), so its figures come from the results announcements it publishes as web pages. They do not say how each ratio is measured.
- **Page numbers** are those of the PDF file, so that the link opens the right page.
- Missing on purpose: banks whose sites refuse automated visits (Federal, Karnataka, Karur Vysya, South Indian, YES) and any figure we could not confirm.

### Recorded data
`npm run db:seed -- --recorded` loads twelve companies from `tests/fixtures/sec` without a network: Infosys, Wipro, Dr. Reddy's, HDFC Bank, Apple, Microsoft, NVIDIA, Alphabet, Amazon, Costco, Coca-Cola and JPMorgan Chase. The figures are real but frozen. It takes about 10 seconds, can be repeated, and refuses to write to a production database.

`scripts/record-sec-fixture.ts` refreshes it and warns if trimming changed any figure. Only Apple has report text so far. `www.sec.gov` can refuse clients that do not name themselves, so set `SEC_USER_AGENT` before running it with `--text`.

### Licensed India vendor
- An adapter exists as a **placeholder**. Its wire format is assumed, because no vendor is connected. Expect to change `providers/india-vendor/schema.ts` when one is.
- It needs `INDIA_VENDOR_BASE_URL`, `INDIA_VENDOR_API_KEY` and `INDIA_VENDOR_LICENCE_REF`. Without the licence reference it refuses to run.

### User uploads
- A PDF the user adds. Licence `USER`, visible only to the owner. It gives searchable text, not computed metrics.

### Not allowed
- **NSE, BSE and Yahoo must not be scraped.** There is no code path to them.

## The company list

`src/server/market/small-list.ts` holds 58 companies typed by hand: the twelve with recorded figures, thirty large Indian names and the other listed private sector banks. That is enough to run and test the app.

A full list is private. Set `INSTRUMENT_LIST_SOURCE` to a file path or an https address, and `npm run db:seed` and the weekly `refreshInstruments` job add its rows to ours. If the list is set but cannot be read, the job fails instead of loading less. On Vercel use an address, because a file outside the repository is not deployed.

`scripts/build-company-list.mjs` writes such a file with the US companies from the SEC's public ticker file. Indian listings must come from a licensed source. Never commit a list: exchanges and brokers have terms on theirs.

## Phases

| Phase | Coverage | Blocked by |
| --- | --- | --- |
| 1 | Top 500 Indian companies | Licence |
| 2 | Rest of NSE | Licence |
| 3 | BSE-only | BSE terms |
| 4 | US | Nothing. Built first because the data is public |

`Instrument.phase` stores this. US filings prove the pipeline. US **prices** also need a licensed source, so US market value and P/E stay "Not available" until one exists.

## Raw statement lines

`marketService.getStatementLines(id, { periodType, limit })` returns the accounts as reported, newest first, for charts such as sales to profit. Every line is a number or null. `derived` names lines worked out exactly from two reported ones: gross profit, cost of revenue, and `operatingExpenses` (gross profit minus EBIT, so after other operating income). `breaks` names lines whose definition changed, so a chart must not join them to earlier years. Always format amounts with the returned `currency`.

## Freshness and labels

- Each quote is `EOD` or `DELAYED` and shows its date. We never say "live" or "real-time".
- Statements show the period end and the filing date.
- Staff see the newest row per source in `/admin/system`.
- Targets are NFR-DATA-01 and NFR-DATA-02 in [non-functional.md](../requirements/non-functional.md).

## Numbers and currency

- Money is stored in the statement's own currency and in absolute units. Lakh and crore are display formats only.
- Portfolio totals convert with `FxRate` and show the rate's date. Without a rate there is no total.
- We store raw and adjusted closes. Splits and bonuses change the adjusted one.
- An unknown or ambiguous symbol is never guessed.
