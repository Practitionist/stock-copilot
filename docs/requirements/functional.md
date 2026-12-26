# Functional requirements

What the product must do, and how we know it does it. Data shapes named here (`AskRequest`, `ThesisView` and so on) are in `src/contracts`.

**How to read this**

- **Priority:** Must (the product needs it), Should (important, can follow), Could (nice to have).
- **Phase:** R1 is the first version. R2 and R3 come later.
- **R1 means in scope. It does not mean finished.** A requirement is done when its row in [traceability.md](traceability.md) names a passing test.

## Rules that apply to every requirement

1. Code computes numbers. AI explains them.
2. A missing value is null with a reason, shown as "Not available".
3. A user can read and change only their own data.
4. No buy, sell or hold calls, target prices, position sizes or stop-losses, anywhere.
5. A blocked or failed action says what happened and what to do next.

## Copilot

The front door. The user asks a question in plain English and gets a cited answer.

| ID | Requirement | Priority | Phase | Accepted when |
| --- | --- | --- | --- | --- |
| FR-COP-01 | A signed-in user can ask a question of 3 to 2,000 characters, with up to 5 companies attached. | Must | R1 | Input outside `askRequestSchema` returns `INVALID_INPUT` and nothing is charged. |
| FR-COP-02 | The user sees progress while the answer is prepared. | Must | R1 | `started` arrives first, then `progress` events. Unchecked prose is never sent, in any event. |
| FR-COP-03 | Every number in an answer matches a cited fact or a cited passage. | Must | R1 | An invented number is caught by the validator. After one failed repair the block is removed and listed in `gaps`. |
| FR-COP-04 | Every citation opens its source: label, date, licence, formula version or quoted passage. | Must | R1 | Each id in `citationIds` exists in `citations`. A passage quote is found word for word in the stored chunk. |
| FR-COP-05 | The user picks quick or deep. Quick is the default. | Must | R1 | The quick agent stops at 8 steps or 30 seconds. A deep memo stops within 5 minutes. |
| FR-COP-06 | A question that asks for advice gets the evidence on both sides, with no verdict. | Must | R1 | "Should I buy X?" returns evidence for and against, and says we do not give a view. This also works for common Hindi and Hinglish phrasing. |
| FR-COP-07 | Prompt attacks and topics we do not cover (F&O tips, crypto) are declined with a useful alternative. | Must | R1 | Outcome is `DECLINED`, not charged, and the message offers something we can do. |
| FR-COP-08 | When something is unknown, the answer says so. | Must | R1 | `gaps` names the missing item. No estimate appears in its place. |
| FR-COP-09 | Without an AI key, the copilot still returns facts and passages. | Must | R1 | Outcome is `FACTS_ONLY`, `modelLabel` is null, and nothing is charged. |
| FR-COP-10 | The same request sent twice runs once. | Must | R1 | Two calls with one `idempotencyKey` create one `AiRun` and one debit. |
| FR-COP-11 | The user can cancel a running answer. | Should | R1 | The run ends as `CANCELLED` and the allowance is returned. |
| FR-COP-12 | Conversations are listed, reopened and deleted. | Must | R1 | Another user's conversation id returns `NOT_FOUND`. |
| FR-COP-13 | The user can include their portfolio as context, for one question at a time. | Should | R1 | Holdings are read only when `includePortfolio` is true, and only the session user's. |
| FR-COP-14 | If most of an answer is removed by the checker, it is not charged. | Must | R1 | `charged` is false in the message and a `REFUND` entry exists. |
| FR-COP-15 | A lens can shape an answer. | Should | R1 | Only a lens with an active, `PASSED` version can be used. The version id is stored in `AiRun.promptRefs`. |

## Company page

One readable page per company. Public and searchable.

| ID | Requirement | Priority | Phase | Accepted when |
| --- | --- | --- | --- | --- |
| FR-COM-01 | Anyone can find a company by name or symbol. | Must | R1 | A misspelt name still returns close matches (trigram search). An unknown symbol returns no match, never another company. |
| FR-COM-02 | The page shows an overview, financials, valuation, forensic checks, filings, events, guidance and peers. | Must | R1 | Every section renders for a covered company. Empty sections explain why they are empty. |
| FR-COM-03 | Every number shows its source and date. | Must | R1 | Opening a number shows source, as-of date, licence and formula version. |
| FR-COM-04 | A missing value shows "Not available" and the reason. | Must | R1 | `value: null` always has a `reason`. No zero, dash or estimate replaces it. |
| FR-COM-05 | Prices are labelled end of day or delayed. | Must | R1 | The words "live" and "real-time" do not appear near a price. |
| FR-COM-06 | Company pages can be read without an account and indexed by search engines. | Should | R1 | The page returns 200 to an anonymous request and has a title, description and canonical link. |
| FR-COM-07 | Banks and NBFCs show lender metrics in place of ones that do not apply. | Must | R1 | For a bank, Beneish and Altman read "Does not apply to lenders"; bad loans and capital adequacy are shown when data exists. |

## Thesis tracker

The user writes why they own a company. The product checks those reasons when new information lands.

| ID | Requirement | Priority | Phase | Accepted when |
| --- | --- | --- | --- | --- |
| FR-THS-01 | A user can save a thesis with 1 to 8 reasons (claims). | Must | R1 | `thesisInputSchema` is enforced. A metric claim needs a known metric key, operator, threshold and period type. |
| FR-THS-02 | The copilot can draft a thesis. The user must confirm it before it is saved. | Must | R1 | The `draftThesis` tool writes no `Thesis` row. Saving is a separate user action. |
| FR-THS-03 | Metric claims are checked by code when a new filing or statement lands. | Must | R1 | The check stores the observed value and links to the statement used. |
| FR-THS-04 | Text claims are checked by an AI read of the new filing. | Should | R1 | The result carries at least one passage citation, or the result is `NO_DATA`. |
| FR-THS-05 | Each check result is `HOLDS`, `WEAKENING`, `BROKEN` or `NO_DATA`, with an explanation. | Must | R1 | Missing data never produces `BROKEN`. |
| FR-THS-06 | The same filing never checks the same claim twice. | Must | R1 | A second call with the same `triggerKey` changes nothing and sends no second alert. |
| FR-THS-07 | The user is told when a thesis changes state. | Must | R1 | One `THESIS_CHANGED` notification per change, linking to the evidence. |
| FR-THS-08 | The number of tracked theses follows the plan. | Must | R1 | Going over the limit returns `PLAN_LIMIT`. Existing theses stay readable after a downgrade. |
| FR-THS-09 | A thesis can be edited, archived and deleted. | Must | R1 | Archived theses are not re-checked and do not use a slot. |

## Red flags

Accounting and governance warnings, computed by code.

| ID | Requirement | Priority | Phase | Accepted when |
| --- | --- | --- | --- | --- |
| FR-FLG-01 | Beneish, Piotroski, Altman, cash conversion and accruals are computed for non-financial companies. | Must | R1 | Each formula has a worked example with a known answer in the unit tests. |
| FR-FLG-02 | Each flag has a severity, a plain explanation, the metrics behind it and the period. | Must | R1 | `RedFlag.metricKeys` is never empty. |
| FR-FLG-03 | Promoter pledge and auditor changes are flagged where data exists. | Should | R1 | Without shareholding data the page says so; it does not say "no pledge". |
| FR-FLG-04 | A flag is a prompt to look closer, not an accusation. | Must | R1 | Copy says "statistical sign", never "fraud" or "manipulator". |

## Promise tracker

What management said it would do, and what happened.

| ID | Requirement | Priority | Phase | Accepted when |
| --- | --- | --- | --- | --- |
| FR-PRM-01 | Management guidance is extracted from filings and transcripts with the exact quote. | Should | R1 | The stored quote is a verbatim substring of its chunk, or the item is rejected. |
| FR-PRM-02 | Each promise is later marked met, missed, dropped or cannot be verified. | Should | R1 | `MET` and `MISSED` on a number are decided by code against a stored metric. |
| FR-PRM-03 | The user can open the original passage for each promise. | Should | R1 | The link opens the filing at the right passage. |

## What changed

Compares two filings from the same company.

| ID | Requirement | Priority | Phase | Accepted when |
| --- | --- | --- | --- | --- |
| FR-DIF-01 | The user can compare two filings of the same type. | Should | R1 | Each stated difference quotes both filings, or says the text is new or removed. |
| FR-DIF-02 | Differences in numbers come from stored statements, not from the model. | Must | R1 | Each number carries a fact citation. |

## Screener

Find companies by the user's own rules.

| ID | Requirement | Priority | Phase | Accepted when |
| --- | --- | --- | --- | --- |
| FR-SCR-01 | The user can type a plain-English screen and see it turned into editable filters. | Must | R1 | `ParsedScreen.understood` and `notUnderstood` are both shown. Nothing is silently dropped. |
| FR-SCR-02 | Filters use only the closed metric list. | Must | R1 | An unknown metric key is rejected by zod. The model never writes SQL. |
| FR-SCR-03 | Results can be sorted and paged. | Must | R1 | Up to 12 filters and 100 rows a page. Sorting is done in Postgres. |
| FR-SCR-04 | Companies with missing values are not treated as passing or as zero. | Must | R1 | A null value fails the filter, and the count of companies without data is stated. |
| FR-SCR-05 | Screens can be saved. | Should | R1 | A saved screen reopens with the same `ScreenQuery`. |

## Compare

Two to five companies side by side.

| ID | Requirement | Priority | Phase | Accepted when |
| --- | --- | --- | --- | --- |
| FR-CMP-01 | Up to 5 companies can be compared on the same metrics. | Must | R1 | Each column shows its own period end. Different currencies are labelled. |
| FR-CMP-02 | Unlike companies are flagged. | Should | R1 | Comparing a bank with a manufacturer shows which metrics do not apply. |

## Portfolio

A record of what the user holds. No broker connection and no trading.

| ID | Requirement | Priority | Phase | Accepted when |
| --- | --- | --- | --- | --- |
| FR-PTF-01 | The user can import a CSV and review it before saving. | Must | R1 | The preview lists unmatched and ambiguous rows. Nothing is saved until `confirm` is true. |
| FR-PTF-02 | An ambiguous symbol is never guessed. | Must | R1 | The row shows candidates and waits for a choice. |
| FR-PTF-03 | Totals across currencies use a dated exchange rate. | Must | R1 | `fxAsOf` is shown. Without a rate, the total is "Not available" with the reason. |
| FR-PTF-04 | The page shows weights, concentration and which holdings have no thesis. | Should | R1 | Observations describe; they never suggest a trade or a size. |
| FR-PTF-05 | Holdings can be edited and deleted. | Must | R1 | Another user's holding id returns `NOT_FOUND`. |

## Watchlists

Lists of companies to follow.

| ID | Requirement | Priority | Phase | Accepted when |
| --- | --- | --- | --- | --- |
| FR-WLS-01 | The user can create, rename and delete watchlists, and add or remove companies. | Must | R1 | Two lists cannot share a name for one user. Adding a company twice is harmless. |

## Inbox

In-app alerts. Email stays off until a sending domain exists.

| ID | Requirement | Priority | Phase | Accepted when |
| --- | --- | --- | --- | --- |
| FR-INB-01 | The user sees thesis changes, new filings, resolved promises, results due, billing notices and, for those who switch it on, a weekly note about what is new. | Must | R1 | Types match `Notification.type` in the schema. |
| FR-INB-02 | The same event is never sent twice. | Must | R1 | `(userId, dedupeKey)` is unique in the database. |
| FR-INB-03 | Alerts can be marked read. The weekly note is off until the user switches it on. | Should | R1 | No note is written when `UserPreference.digest` is false. The same news is never sent twice. |
| FR-INB-04 | The digest can be sent by email. | Could | R2 | Needs `AUTH_EMAIL_ENABLED=true`, a verified domain and `EMAIL_UPDATES` consent. |
| FR-INB-05 | One page tells the user what changed since they last looked, for the companies they own, watch or wrote a reason for. | Should | R1 | A first visit shows the newest year against the one before and says so. A later visit shows only what came after. Each change has its date and source. No prices, advice or ranking; companies follow the user’s own lists. Companies without figures are named. |

## My documents

The user uploads an annual report and asks about it.

| ID | Requirement | Priority | Phase | Accepted when |
| --- | --- | --- | --- | --- |
| FR-DOC-01 | The user can upload a PDF and link it to a company. | Must | R1 | The file is parsed, split into passages and becomes searchable. A failed parse shows why. |
| FR-DOC-02 | An upload is visible only to its owner. | Must | R1 | Search, list, chunk and citation calls by another user return nothing. This has a dedicated test. |
| FR-DOC-03 | Uploading an identical file again does not duplicate it. | Should | R1 | The match is by content hash, per owner. |
| FR-DOC-04 | The user can delete an upload. | Must | R1 | The file, its chunks and embeddings are removed. |
| FR-DOC-05 | The user can paste the link of a PDF instead of uploading it. | Must | R1 | Only public https addresses are opened, robots.txt is followed, and a refusal says why. |
| FR-DOC-06 | A question can go to one or several documents. | Must | R1 | The answer rests on them, with pages. In a transcript an analyst's words are never given as the company's. Our own figures are named when they are used. |
| FR-DOC-07 | With two documents of one company, what was said is set against what was reported. | Must | R1 | Both figures and both pages are shown. A result is given only for the same measure, period and basis. Every other row says why there is none. No verdict on the company. |
| FR-DOC-08 | An annual report shows what people look at twice. | Must | R1 | Each item has the exact words, the page and whose words they are. "The report denies it", "look here" and "we are not sure" are never mixed. A denial is shown only when it is whole and nothing in the report points the other way. Standard text of an auditor raises nothing. No score and no verdict. |
| FR-DOC-05 | Text inside a document is treated as data, not instructions. | Must | R1 | Prompt-injection cases in the eval set pass. |

## Sign-in and accounts

Better Auth is the only session system.

| ID | Requirement | Priority | Phase | Accepted when |
| --- | --- | --- | --- | --- |
| FR-AUT-01 | A user can sign up and sign in with email and password, or with Google when configured. | Must | R1 | Works with email delivery off. The Google button is hidden when it is not configured. |
| FR-AUT-02 | Passwords are stored only as scrypt hashes. | Must | R1 | A test recomputes the stored hash with the expected cost. |
| FR-AUT-03 | Business admins and staff must use two-factor sign-in. | Must | R1 | An admin without two-factor acts as an investor everywhere until it is on, and cannot open admin pages. |
| FR-AUT-04 | Sessions can be revoked. | Must | R1 | A revoked session gets `UNAUTHENTICATED` on its next request. |
| FR-AUT-05 | Sign-in attempts are rate limited across servers. | Must | R1 | The counter is in Postgres, so a second server instance sees it. |
| FR-AUT-06 | Password reset never reveals whether an account exists. | Must | R1 | The response is the same for known and unknown emails. |
| FR-AUT-07 | Role changes happen only through an admin action or the operator script. | Must | R1 | Sign-up and OAuth can create only an `investor`. |

## Onboarding

From sign-up to a first useful answer.

| ID | Requirement | Priority | Phase | Accepted when |
| --- | --- | --- | --- | --- |
| FR-ONB-01 | Onboarding asks for as little as possible: market and consent, then a first question. | Must | R1 | It can be completed in under two minutes. Optional steps can be skipped. |
| FR-ONB-02 | Consent is asked per purpose and stored with the notice version. | Must | R1 | One `ConsentRecord` per purpose. Optional purposes start unticked. |
| FR-ONB-03 | Onboarding ends on a useful screen. | Should | R1 | The user lands on the answer to a first question, or on `/ask`. |

## Plans and billing

Subscriptions with top-ups. Prices live in the database.

| ID | Requirement | Priority | Phase | Accepted when |
| --- | --- | --- | --- | --- |
| FR-BIL-01 | The user sees what is left this month, and when it resets. | Must | R1 | `AllowanceView` matches the sum of the ledger. |
| FR-BIL-02 | Access is granted only by a verified Razorpay webhook. | Must | R1 | A browser callback alone changes nothing. A bad signature is rejected. |
| FR-BIL-03 | A duplicate or late webhook has no second effect. | Must | R1 | Replaying an event leaves balances unchanged. |
| FR-BIL-04 | Usage never goes below zero, even with parallel requests. | Must | R1 | 20 parallel debits on a grant of 5 give 5 successes and 15 `ALLOWANCE_EXHAUSTED`. |
| FR-BIL-05 | Allowances are spent in a fixed order: plan, then the top-up that expires first. | Must | R1 | A test spends across three grants and checks the order. |
| FR-BIL-06 | Failed and mostly removed answers are refunded automatically. | Must | R1 | One refund at most per debit. |
| FR-BIL-07 | The user can cancel. Access lasts to the end of the paid period. | Must | R1 | Status becomes `CANCELLED`, then `EXPIRED` after `currentPeriodEnd`. |
| FR-BIL-08 | Plans cannot be sold in production until the regulatory switch allows it. | Must | R1 | `createCheckout` returns `REGULATORY_GATE` when `canSellPlans` is false. |
| FR-BIL-09 | No plan or advance payment runs longer than one year. | Must | R1 | Only `MONTH` and `YEAR` intervals exist. Top-ups expire within 365 days. |
| FR-BIL-10 | Live payments. | Must | R2 | Live keys are refused until the regulatory switch is set. |

## Privacy centre

The user can see, correct, download and delete their data.

| ID | Requirement | Priority | Phase | Accepted when |
| --- | --- | --- | --- | --- |
| FR-PRV-01 | The user sees what is stored, why, for how long and who processes it. | Must | R1 | `PrivacyOverview.categories` covers every table that holds user data. |
| FR-PRV-02 | The user can download their data. | Must | R1 | The export contains every user-owned row, checked table by table in a test. |
| FR-PRV-03 | The user can delete their account. | Must | R1 | Only the categories in the retention schedule remain, with the user id removed where the schema allows. |
| FR-PRV-04 | The user can give and withdraw consent. | Must | R1 | Withdrawal is as easy as consent. Withdrawing `AI_PROCESSING` stops AI runs and leaves the rest working. |
| FR-PRV-05 | The user can ask for a correction or raise a grievance. | Must | R1 | The request has a due date and a visible status. |
| FR-PRV-06 | The user can name a nominee. | Must | R1 | One nominee per user; it can be changed or removed. |
| FR-PRV-07 | The user can delete a single conversation, thesis, upload or portfolio. | Must | R1 | Deletion does not need a support request. |

## Admin and operations

For the business admin and the staff engineer.

| ID | Requirement | Priority | Phase | Accepted when |
| --- | --- | --- | --- | --- |
| FR-ADM-01 | A business admin can draft, test, activate and roll back a lens. | Must | R1 | Only a `PASSED` version can be activated. Every action writes an `AuditLog` row. |
| FR-ADM-02 | A lens with a real investor's name, a verdict or position sizing is rejected. | Must | R1 | The automatic checks fail the version. |
| FR-ADM-03 | A business admin can grant usage with a reason. | Should | R1 | The grant is a ledger entry with the actor and reason. |
| FR-ADM-04 | A business admin can manage plans, prices and corrections. | Must | R1 | A price change creates or deactivates rows; past payments are untouched. |
| FR-ADM-05 | Staff can see job health, AI runs and data freshness. | Must | R1 | A failed job is visible with its error. Anything not wired up says "Not configured". |
| FR-ADM-06 | Staff viewing AI runs do not see a user's questions or holdings by default. | Should | R1 | The list shows ids, status, cost and validation, not content. |
| FR-ADM-07 | A business admin can write, run and judge test questions about real companies. | Must | R1 | A run makes no conversation, board or charge. A new answer clears the verdict and shows the one before. |
| FR-ADM-08 | Staff can read the test results and open their AI runs. | Must | R1 | Read only. No customer's question is shown. |
| FR-ADM-09 | A business admin can start a guide or a test question from a sample. | Should | R1 | A guide becomes a draft. Nothing goes live, and other roles cannot see or use the samples. |

## Trust and public pages

Why anyone should believe the numbers.

| ID | Requirement | Priority | Phase | Accepted when |
| --- | --- | --- | --- | --- |
| FR-TRU-01 | The methodology page explains every metric, formula and version. | Must | R1 | Built from the metric registry, so it cannot drift from the code. |
| FR-TRU-02 | Mistakes are published. | Must | R1 | `/corrections` lists every published `Correction`. |
| FR-TRU-03 | Legal pages exist: terms, privacy, disclaimer, data sources, grievance. | Must | R1 | Marked as drafts. |
| FR-TRU-04 | Every AI answer carries the AI disclosure. | Must | R1 | The server attaches `AI_DISCLOSURE`; the client cannot remove it. |

## Regulatory switch

One place that decides what the product may do.

| ID | Requirement | Priority | Phase | Accepted when |
| --- | --- | --- | --- | --- |
| FR-REG-01 | Without a registration number, the product runs in research-tool mode. | Must | R1 | `registered`, `canChargeForDeepMemo` and `canPublishModelPortfolios` are false. |
| FR-REG-02 | Recommendations are never possible, in any mode. | Must | R1 | `canGiveRecommendations` is the literal `false`. |
| FR-REG-03 | Unlicensed and test data cannot be served in production. | Must | R1 | `visibleLicences()` excludes `UNLICENSED` and `TEST` when `NODE_ENV` is production. |
| FR-REG-04 | Model portfolios and paid deep memos after registration. | Could | R3 | Needs `SEBI_RA_REGISTRATION`. No performance claims before a real record exists. |

## Later

WhatsApp alerts, broker sync, Hindi and regional languages, IPOs and mutual funds, concall audio, a mobile app, a public MCP server, backtesting and automatic memory.

## Not planned

Order execution, F&O tips and real-investor personas.
