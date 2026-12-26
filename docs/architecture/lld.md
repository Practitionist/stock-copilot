# Low-level design

One section per module: what it is responsible for, what others may call, what data it owns, and how the hard parts work. Public signatures come from `src/contracts/services.ts`, which wins if this page disagrees.

**Status.** Sections marked *in code* describe files that existed when this page was last updated (24 December 2026). Sections marked *design* follow the contract and schema, and may differ in detail until the code lands. "In code" does not mean tested. See [traceability.md](../requirements/traceability.md).

- [Shared parts](#shared-parts)
- [Finance](#finance)
- [Market](#market)
- [Filings](#filings)
- [AI](#ai)
- [Thesis](#thesis)
- [Billing](#billing)
- [Auth](#auth)
- [Privacy](#privacy)
- [Workspace](#workspace)
- [Admin and jobs](#admin-and-jobs)

## Shared parts

*In code: `src/server/lib`, `env.ts`, `db.ts`, `policy.ts`.*

- **`route(options, handler)`** builds every API route: request id, same-origin check, session, role, rate limit, zod body, typed error.
- **`AppError(code, message, details?)`** carries a message that is safe to show. The code sets the HTTP status.
- **`rateLimit(key, { max, windowSec })`** is a fixed window in Postgres, so it holds across server instances. One SQL statement inserts or increments, so there is no race.
- **`log`** writes one JSON line with the request id. It accepts only ids, numbers and short strings.
- **`env()`** validates once and caches. Blank counts as unset. No secret has a default.
- **`db`** connects on first use. A database on another machine is reached only over TLS with its certificate checked. In production every statement outside a transaction may get another connection, so use `SET LOCAL` and `pg_advisory_xact_lock`, never session settings.
- **`policy()` and `visibleLicences()`** are the only sources for regulatory and licence decisions.

## Finance

*In code: `src/server/finance`.*

**Responsible for** every number we calculate. Pure functions: no database, network or environment.

| Function | Returns |
| --- | --- |
| `computeMetrics(input)` | Every metric for every period, with status, missing inputs, formula version and lineage |
| `checkIntegrity(items)` | Failed accounting checks. Empty means clean |
| `detectRedFlags(metrics, entityType)` | Flags with severity, explanation and period |
| `dcf(input)` | Value per share and a sensitivity grid, or an error in words |
| `calculate(name, args)` | One named calculation for the AI, or null |

**How it computes.** Periods are sorted into a series using one basis. A `Calc` object reads the inputs a formula asks for and writes down each one it used or could not find. If anything is missing, the result is thrown away and the row is stored as `INSUFFICIENT_DATA` with the list. A formula therefore cannot leak a half answer.

Formulas, rules and limits are in [finance-engine.md](../ai/finance-engine.md).

## Market

*In code: `src/server/market` and `src/server/screener`.*

**Responsible for** companies, prices, statements, stored metrics and screening. **Owns** `Instrument`, `PriceBar`, `StatementPeriod`, `MetricValue`, `ShareholdingPeriod`, `CorporateEvent`, `FxRate`.

| Function | Notes |
| --- | --- |
| `searchInstruments(q, opts)` | Exact symbol or ISIN, then prefix, then spelling-tolerant |
| `getInstrument(id)` | By id such as `NSE:TCS` |
| `getQuote(id)` | Null when there is no licensed price |
| `getMetrics(id, keys, opts)` | Newest first. Filtered by licence |
| `getRedFlags(id)` | From stored metrics |
| `getCompany(id)` | Everything the company page needs, with `dataGaps` |
| `runScreen(query)` | Filters over `MetricValue` where `isLatest` is true |
| `getFxRate(pair)` | Rate and its date, or null |
| `getBars(id, days)` | Daily prices |

### Resolving a symbol

`resolveInstrument` returns a match only when there is exactly one possible reading. "HAL" in two countries, or a half-known name, returns candidates. The copilot and the CSV import both use it, so neither can guess.

### Statement versioning

A company can change figures it already reported. We keep both.

1. Take a lock for the company, so two jobs cannot ingest it at once.
2. Group incoming statements by basis, period type and period end, oldest filing first.
3. For each one, look for a stored row that came from the same filing.
   - **Same filing, same numbers:** do nothing. Re-running a job is safe.
   - **Same filing, different numbers:** our reading of it changed, for example a tag mapping was fixed. Correct the row in place.
   - **New filing:** insert a row with the next `version`.
4. Link the chain: each older row gets `supersededById` of the next one. The newest has null.
5. Run `checkIntegrity` and store any failures in `integrity`.

Reads use rows where `supersededById` is null. Old rows stay so that an old thesis check can still be explained.

### Recomputing metrics

After new statements arrive, `recomputeMetrics(instrumentId)`:

1. chooses consolidated accounts if there are any, else standalone;
2. drops the price if its currency differs from the accounts;
3. runs the finance engine;
4. works out the **strictest licence** among all inputs and stores it with the value. One unlicensed input makes the result unlicensed;
5. replaces all rows for the company in one transaction and marks the newest per metric as latest.

### Screening

Each filter becomes a condition on `metric_values` for one key with `is_latest = true` and `value` not null. Values are bound as parameters. Missing values never pass. The screen should say how many companies had no data; the current result does not carry that count. Results are ordered with a stable tie-break on company id, so pages do not overlap. Filters on an amount need one country, because rupees and dollars cannot be compared.

## Filings

*In code: `src/server/filings`.*

**Responsible for** documents: finding, storing, splitting, searching. **Owns** `Filing`, `DocumentChunk`.

| Function | Notes |
| --- | --- |
| `search({ query, instrumentIds, filingIds, viewerId, limit })` | `viewerId` is required, and may be null for a visitor |
| `listFilings(instrumentId, viewerId)` | Shared filings plus the viewer's own uploads |
| `getChunks(filingId, viewerId)` | Same ownership rule |
| `ingestUpload({ userId, instrumentId, title, bytes })` | Checks, stores and queues |
| `deleteUpload(userId, filingId)` | Removes file, chunks, vectors, and everything saved that rests on it |

### Ingesting a document

States are drawn in [state-machines.md](../diagrams/state-machines.md#document-ingestion).

**Shared SEC filings** (`process.ts`). For each company we read the newest two annual, four quarterly and six current reports.

1. Fetch the HTML from the SEC, up to 40 MB.
2. Turn it into blocks and mark the report's own sections, such as "Item 1A".
3. Split into passages of about 700 tokens with an 80-token overlap.
4. In one transaction, replace the filing's passages and mark it `INDEXED`.
5. A failure is stored with its reason and tried again after a day. If the SEC refuses us, the whole job stops asking.

**Uploads** (`uploads.ts`). PDF only, up to 50 MB and 1,000 pages, 100 documents per user. The file is read during the request. If it cannot be read, the user is told and nothing is stored. The same file from the same user is recognised by its hash.

**Links** (`link/`, `documents.ts`). The same reading, from a web address. PDF by its first bytes, 50 MB, 90 seconds in all and 15 without a sign of life, counted in the transfer allowance.

**Reading** (`read/`). Rules, no AI: page headings go, cut sentences are joined, and the kind, company, period and date are worked out. In the transcript of a call each passage holds one person's words, and `section` says who it is and whether that is management or an analyst. A role the document does not give is "not stated".

**What to look at twice** (`warnings/`), for an annual report. Rules, no AI. `find.ts` knows which pages are the auditor's report and on which accounts, whole or standalone. Most of an auditor's report is standard text that names fraud and doubt without saying there is any, so a rule needs words that say it happened. Each of the 18 subjects ends in one of four states: the report says it, look here, the report denies it, or we are not sure of anything. "Denies" is the one that must never be wrong (`deny.ts`): it needs a whole sentence without conditions, on exactly this subject, by the one who can say it for this company, and a wide search of the whole report must find nothing that points the other way. A denial for a part of the subject, or a denial beside such words, becomes "look here". `page.ts` takes running headers out of the sentences, and finds the unit of an amount that has none beside it: the one the page gives for all its amounts, or the one above the row. A quote is never changed. When no unit is found, the person is told to check the page. The words for all of them are in `src/contracts/warnings.ts`. Our accounting checks run on the figures of the same report through `flagsInReport`. A report of the year before is set beside it.

**Whose it is and when** (`read/recognise.ts`). A full company name counts when it stands on the first page or on several pages. The site of the link, and the name at the foot of the pages, settle it when names compete. One name somewhere inside is never enough: then the page asks the person. A deck is about the latest quarter it repeats most.

**Said and reported** (`said/`). Rules, no AI. `extract.ts` finds in each document, once, the ranges, dated plans and aims of the company and the figures it reports. `match.ts` pairs them across one person's documents of a company. A result needs the same measure, part of the company, basis and comparison, stated for the figure itself or confirmed by a second sentence with the same figure. Otherwise the row says why there is none. The words for results and reasons are in `src/contracts/said.ts` and nowhere else.

In production the browser sends the file straight to a private bucket, in any store that speaks S3 (`storage.ts`). It first says how big the file is. Our server refuses more than 50 MB, then signs a link for one PDF of exactly that size at one address, which ends after 30 minutes. Until then the link could send the file again. That can only replace the person's own waiting file, and the nightly clean-up takes what is left. The server then reads the file itself, never more than 50 MB of it, and checks it again. `purgeExpired` deletes files that nobody finished within a day.

**Reading the figures of a report** (`src/server/reports`). Code, not a model, finds the balance sheet, profit and loss and cash flow and copies each printed figure with its page, place, unit and accounts (group or company alone). AI is asked only for names of rows our own list does not know, and never sees a figure. What we are not sure of stays empty and is named on the screen. Worth knowing:

- Titles come in many shapes: with space between the letters ("BA L A NCE SHEE T"), printed up the side of the table, or in the plural.
- A report can hold the group accounts twice, under Indian rules and under IFRS. We read the ones that say they are Indian, say so, and never fill a gap in one set from the other. Pages that name no rules belong to the set around them. If only the IFRS set names its rules, the fuller set is read.
- The total owed by a bank is a sum of rows we know. If its page has a row we do not know, the total stays empty.
- When two reports give different figures for one year, the newer report is used and the older one is named in a check.
- A sum printed without a name gets one only when it is exactly the sum of its section and the section ends there. A sum in the middle of a section stays without a name. Revenue printed only in parts is added up only when the parts and other income give the printed total.
- A sheet can hold two printed pages, one of them turned. Each is read on its own.
- The file is never fetched whole for this: PDF.js asks for the pieces that the likely pages need (`src/lib/pdf-ranges.ts`), and so does the page shown beside the figures.
- We do not read bad loans, net interest margin, CASA or capital adequacy. They stand in notes and tables that differ from bank to bank.

**Years that cannot be compared** (`src/server/finance/comparable.ts`). A merger looks like growth. A reason comes only from the reviewed list of mergers, from rows of the report such as "Addition on amalgamation", or from two reports that give different figures for one year. It is stored with the confirmed year, travels with each figure as `caution`, and is said in every board block that compares across it (only for the years, periods and lines the block shows), in a what-if, and beside an answer. Without a reason, revenue up by half or down by a third gets "Check this". Of 124 company years we hold, six were beyond that: five of one chip maker and one merger.

`npm run reports:check -- <folder>` reads real reports from `<folder>/<company>/<year>.pdf` through the same code and compares them with figures a person read from the same pages (`tests/fixtures/reports/real.json`). Reports belong to their companies, so none is kept here and CI does not run it. Run it after a change to the reader. In December 2026 it read thirteen reports of five companies: 1,052 of 1,052 figures right. Read cold, before any change to the reader, the three newest companies gave 170 of 258 right, none wrong and 88 left empty. Expect something like that for a company it has not met.

**Vectors** are added later by the `embedPending` job, if an AI key exists. An upload is sent for embedding only if its owner has given `AI_PROCESSING` consent. Without vectors, word search still works.

### Hybrid search with rank fusion

Exact words matter ("contingent liabilities") and so does meaning ("money the company might owe"). We run both and merge.

1. **Scope first.** Both queries filter by company or filing, by licence, and by owner: shared documents, or the viewer's own. This is in the SQL, not applied afterwards. Rows are checked once more when loaded.
2. **Word search:** Postgres full text, best 60. Passages with every word come first, then passages with any.
3. **Meaning search:** cosine distance between vectors from the same model, best 60. Skipped if there is no key or the provider fails.
4. **Merge** with reciprocal rank fusion: `score = sum of 1 / (60 + rank)` over the lists a passage appears in. The 60 is the usual default. It stops one list from dominating, and avoids comparing two scores on different scales.
5. Return the top results with page, section, filing, source and licence.

**Watch this.** pgvector's HNSW index applies filters while it walks the index, and by default looks at 40 candidates. A narrow filter can then return fewer rows than asked. Test recall for one small company inside a large table, and consider iterative scans or an exact scan for narrow filters.

## AI

*In code: config, runtime, policy gate, prompts, tools, agents, evidence ledger, filing diff, checker, conversations. Design: lens tests and guidance extraction.*

**Responsible for** answers, memos, drafts and reading text for other modules. **Owns** `Conversation`, `Message`, `AiRun`, `AiRunStep`, `Lens`, `LensVersion`, `GuidanceItem`.

| Function | Notes |
| --- | --- |
| `ask({ userId, request, signal, emit })` | Runs a question and emits `CopilotEvent`s |
| `status()` | Whether AI is configured, and why not |

### Running a question

1. Look for a run with this idempotency key. If there is one, replay its answer or wait for it. The key is tied to the user, so nobody can guess another person's.
2. Open the conversation. Another user's id gives `NOT_FOUND`.
3. Insert `AiRun` as `RUNNING`, save the question, and emit `started`.
4. Run the policy gate. It is rules only and costs nothing. A declined question ends here, uncharged.
5. Check that AI is on, the user has given `AI_PROCESSING` consent, and both daily budgets have room. If not, answer with facts and passages, uncharged.
6. Debit the allowance.
7. Run the agent with tools. The evidence ledger gives out ids `f1`, `p1` and so on.
8. Check the draft. If it fails, repair once and check again. If the repair is worse than the draft, keep the draft.
9. Remove what still fails and list it in `gaps`.
10. Save the answer and close the run in one transaction. If the run was cancelled in the meantime, nothing is saved.
11. Refund if it failed, was cancelled, or lost most of its content. Then emit `done`.

A cancel can come from another tab, so the server also looks at the run's status every two seconds.

The parts are explained in [agent-design.md](../ai/agent-design.md) and [harness.md](../ai/harness.md).

## Thesis

*Design.*

**Responsible for** theses, claims, checks and the alert when something changes. **Owns** `Thesis`, `ThesisClaim`, `ThesisCheck`.

Shared function: `recheckForInstrument(instrumentId, triggerKey)`, returning `{ checked, changed }`. Create, edit, archive and delete are used only by our own pages.

### Checking a claim

- **Number claim:** read the newest `MetricValue` for the key and period type, and compare. `HOLDS` if the condition is true. `BROKEN` if it is false. `WEAKENING` if it still holds but has moved clearly towards the threshold. `NO_DATA` if the value is missing. The margin for "clearly" is a named constant in the module.
- **Text claim:** search the new filing for relevant passages and ask the model for a verdict with exact quotes. Code then checks that each quote is in the passage. No valid quote means `NO_DATA`. The model's `WEAKENS` maps to `WEAKENING` and `CONTRADICTS` to `BROKEN`.

**Thesis status** is worked out from its claims: any `BROKEN` makes it `BROKEN`, else any `WEAKENING` makes it `WATCH`, else at least one `HOLDS` makes it `INTACT`. If nothing could be checked, the status stays as it was.

### Making re-checks safe to repeat

A job can run twice. Two filings can arrive together.

1. `triggerKey` names the newest data: a filing id, `statement:<id>`, `price:<date>`, or `manual:<timestamp>` for a user's request.
2. For each claim, insert a `ThesisCheck`. The unique pair `(claimId, triggerKey)` means the second insert does nothing.
3. Only when the row was newly inserted do we update the claim and the thesis, in the same transaction.
4. Only when the thesis status changed do we add a notification, with a `dedupeKey` built from the thesis and trigger. `(userId, dedupeKey)` is unique.

So a repeat run finds existing rows, changes nothing and sends nothing.

## Billing

*In code: `src/server/billing`.*

**Responsible for** plans, allowance, payments and the ledger. **Owns** `Plan`, `PlanPrice`, `TopupPack`, `Subscription`, `CreditGrant`, `UsageEntry`, `Payment`, `WebhookEvent`.

| Function | Notes |
| --- | --- |
| `getAllowance(userId)` | Also issues this month's grant if it is due |
| `debitForRun({ userId, runId, depth })` | Safe to repeat for the same run |
| `refundRun(runId, reason)` | At most one refund per debit |
| `assertThesisSlot(userId)` | Throws `PLAN_LIMIT`. Archived theses do not count |
| `createCheckout(userId, request)` | Blocked by `policy().canSellPlans` |
| `receiveWebhook(rawBody, headers)` | The only code that grants paid access |

### Debiting a grant

1. Start a transaction and lock the user's row. All balance changes for one person happen one at a time.
2. If this run already has a debit, stop. It was charged.
3. Issue this month's grant if it does not exist. The unique key makes this safe to repeat.
4. Select usable grants with `FOR UPDATE`, in this order: plan and free allowance, then top-ups. Within each group, soonest to expire first.
5. Take 1 from the first.
6. If there is none, throw `ALLOWANCE_EXHAUSTED`. Nothing has changed.
7. Lower `remaining` and add a `UsageEntry` with key `debit:<runId>:<grantId>`.

The database also refuses a `remaining` below zero. That is a second lock on the same door.

**Refund:** for each debit of the run, add an entry with key `refund:<debitId>` and put the units back in the same grant. If the grant has expired, the unit is returned to an expired grant and cannot be used.

### Handling a webhook

1. Check the HMAC-SHA256 signature over the **raw** body, in constant time.
2. Store the event under its provider id. Only the fields we use are kept. Payer email, phone and card details are dropped.
3. Lock the event row. If it was processed, stop.
4. Apply it. Check amount and currency against our own record before granting anything.
5. The outcome is **applied**, **ignored** (nothing to do), or **held** (a person must look, for example a partial refund).
6. If the event refers to something we have not seen yet, fail, so that Razorpay sends it again.

### Nightly

`runBillingMaintenance()` records expiries, closes finished subscriptions and compares every grant with its entries. A mismatch is reported and never corrected automatically.

## Auth

*In code: `src/server/auth`.*

**Responsible for** sign-in, sessions and roles. Better Auth is the only session system.

- `getSessionUser(headers)` for routes, `requireUser(roles?)` for pages.
- **Staff powers need two-factor.** Until it is on, `effectiveRole` returns `investor` everywhere.
- **No cookie cache.** Each request reads the session row, so a revoked session or changed role applies at once.
- Staff and two-factor accounts must use password plus code. Google sign-in would skip the second factor, so it is refused for them.
- Sign-in attempts are limited per account (by hash of the email) and per address.
- Passwords are hashed by Better Auth (scrypt). See [setup](../setup/better-auth-and-resend.md).
- Better Auth's own admin endpoints are blocked. Staff actions go through `/api/admin`, where they are logged.

## Privacy

*In code: `src/server/privacy`.*

**Responsible for** consent, export, correction, erasure, grievances and nominees. **Owns** `ConsentRecord`, `PrivacyRequest`, `Nominee`.

- **Consent is opt-in and append-only.** The latest row for a purpose is the answer. No row means no.
- `ACCOUNT` and `RESEARCH_TERMS` are required. Withdrawing them means deleting the account. `AI_PROCESSING` and `EMAIL_UPDATES` can be withdrawn alone.
- **One inventory** (`inventory.ts`) lists every table with user data. Export and erasure both read it. Passwords, tokens and two-factor keys are left out of the export.

**Erasing an account**

1. Ask for the password again. An account with only Google must have signed in within 10 minutes.
2. Record an `ERASURE` request.
3. Do outside systems first: stop subscriptions at Razorpay, then delete files from storage. If either fails, stop. The user still has an account to try again from, and nobody is charged after leaving.
4. In one transaction: strip the records we must keep, delete old-table rows, then delete the user, which cascades.
5. Store the report: what was deleted, what was kept, until when and why.

**Deleting one document** (`deleted-source.ts`, `redact.ts`) happens in one transaction. Every sentence, headline, title, note and check that cites it goes, in whatever words and also when it cites another source as well. So do suggested questions, notes about what is missing, and what is said without a source in an answer whose run read the document. The record of the run is cleaned too. Copies of those sentences in a thesis, a note or a shared board are found by their words. A person's own questions stay. An answer that is still being written is checked before it is saved. Answers from before this rule are cleaned by the nightly job.

`purgeExpiredRecords()` runs nightly and deletes kept records once their period ends.

Rules and the retention schedule are in [security-privacy.md](security-privacy.md).

## Workspace

*In code: portfolio and watchlists in `src/server/portfolio`. Design: saved screens and notifications.*

- **CSV import** is two calls with the same input. The first returns `ImportPreview`. The second, with `confirm: true`, saves. The server parses again and does not trust the preview sent back.
- **Totals** use `FxRate`. If a price or a rate is missing, that holding has no base value, `pricedCount` says how many were priced, and `dataGaps` explains.
- **Observations** describe ("One holding is 42% of the total"). They never suggest an action.
- **Notifications** are inserted with `skipDuplicates` on `(userId, dedupeKey)`.

## Admin and jobs

*In code: `src/server/admin` and `src/server/jobs`. Design: lens management.*

- Every admin action writes an `AuditLog` row with actor, target, reason and request id, in the same transaction.
- Every job writes a `JobRun` with counts and any error, and can be re-run.
- Lens release rules are in [prompts-and-lenses.md](../ai/prompts-and-lenses.md). The job list is in [operations.md](operations.md#jobs).
