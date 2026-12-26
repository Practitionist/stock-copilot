# API

Our own web app is the only client. There is no public API yet, so routes can change without notice.

**Status.** Every route listed here exists (24 December 2026), and `tests/integration/authz.test.ts` fails if a route is added or removed without saying who may use it. Pages read data on the server, and portfolio, watchlist and screener changes go through server actions, so those have no route. Routes exist only for what the browser must call itself.

## Conventions

- JSON in and out. Bodies are checked with the zod schemas in `src/contracts`.
- The session cookie identifies the user. No route accepts a user id for the caller's own data.
- State-changing requests from another site are refused.
- Private responses use `cache-control: private, no-store`.
- Responses carry `x-request-id`. Quote it when reporting a problem.
- Dates are ISO strings. Charged money is an integer in minor units.

## Errors

```json
{ "error": { "code": "ALLOWANCE_EXHAUSTED", "message": "You have used all your quick answers.", "requestId": "..." } }
```

`message` is written for users. `details` is optional and lists invalid fields.

| Code | HTTP | Meaning | What the screen does |
| --- | --- | --- | --- |
| `UNAUTHENTICATED` | 401 | Not signed in | Send to sign-in, then back |
| `FORBIDDEN` | 403 | Signed in, but not allowed. Also a missing AI consent | Explain |
| `NOT_FOUND` | 404 | Does not exist, or is not yours | Say it was not found |
| `INVALID_INPUT` | 400 | The body failed its schema | Mark the fields |
| `RATE_LIMITED` | 429 | Too many requests | Ask to wait |
| `ALLOWANCE_EXHAUSTED` | 402 | No answers left | Show the reset date and options |
| `PLAN_LIMIT` | 402 | A plan limit, such as tracked theses | Offer archive or upgrade |
| `CONFLICT` | 409 | Clashes with the current state | Refresh |
| `NOT_CONFIGURED` | 503 | A feature lacks its keys or licence | Say it is not switched on |
| `REGULATORY_GATE` | 403 | The policy switch blocks it | Explain plainly |
| `UNAVAILABLE` | 503 | A service we need is down | Offer retry |
| `INTERNAL` | 500 | A bug | Apologise and show the request id |

## Copilot stream

`POST /api/copilot`, body `AskRequest`. The response is `text/event-stream`. Each message is one JSON object matching `copilotEventSchema`:

```text
data: {"type":"started","runId":"...","conversationId":"..."}

data: {"type":"progress","stage":"reading","label":"Reading reported numbers"}

data: {"type":"progress","stage":"checking","label":"Checking every number"}

data: {"type":"done","runId":"...","message":{"type":"answer","outcome":"VERIFIED", ...}}
```

| Event | When | Notes |
| --- | --- | --- |
| `started` | Once, first | Save `conversationId` for the next question |
| `progress` | Many | Stages: `planning`, `reading`, `calculating`, `writing`, `checking`, `repairing` |
| `board` | When the board changed, before the words are written | Holds the new `version`. Load the board again. Can repeat after a reconnect: ignore a version you have |
| `done` | Once, last, on success | Holds the whole checked message |
| `error` | Once, last, on failure | Holds `code` and `message`. Nothing is charged |

**Rules**

- **No draft text is ever sent.** The answer arrives whole, after the checker. This is why there is no token streaming.
- Errors found before the stream starts (sign-in, input, rate limit) use the normal JSON error and status.
- Closing the connection does not stop the run. `DELETE /api/runs/[id]` does.
- Sending the same `idempotencyKey` again must not start or charge a second run.
- `outcome` is `VERIFIED`, `TRIMMED` (some parts removed), `DECLINED`, `FACTS_ONLY` or `BOARD_EDIT` (a plain order such as "add Wipro", carried out by code and never charged).
- Stopping an answer keeps what was already put on the board, and the message says so.

If the connection drops, the work carries on. Sending the same `idempotencyKey` again follows the same run or returns its stored answer.

## Routes

### Sign-in and account: in code

| Method and path | Access | Purpose |
| --- | --- | --- |
| `* /api/auth/[...all]` | Public | Better Auth. Its `/admin` endpoints return 404. Email endpoints return `NOT_CONFIGURED` while email is off |
| `GET /api/account` | Session | Profile, preferences, sign-in methods, whether staff still need two-factor |
| `PATCH /api/account/preferences` | Session | Market, explanation level, currency, digest, theme |
| `POST /api/account/onboarding` | Session | Preferences and consents. Safe to repeat |

### Billing: in code

| Method and path | Access | Purpose |
| --- | --- | --- |
| `GET /api/billing/allowance` | Session | `AllowanceView` |
| `GET /api/billing/payments` | Session | Payments. Poll after checkout until the webhook marks it captured |
| `POST /api/billing/checkout` | Session, 10 per 10 min | `CheckoutRequest` to `CheckoutSession`. May return `REGULATORY_GATE` |
| `POST /api/billing/cancel` | Session, 5 per 10 min | Stops renewal. Returns the date access ends |
| `POST /api/billing/webhook` | Signature | Razorpay events. The only way to grant paid access |

### Privacy: in code

| Method and path | Access | Purpose |
| --- | --- | --- |
| `GET /api/privacy` | Session | `PrivacyOverview` |
| `GET /api/privacy/export` | Session, 5 per hour, about 200 MB an hour | Download as JSON. Uploads and downloads of files do not count towards it |
| `POST /api/privacy/consents` | Session | Give or withdraw one consent |
| `POST /api/privacy/requests` | Session, 5 per hour | Correction or grievance |
| `PUT`, `DELETE /api/privacy/nominee` | Session | Set or remove the nominee |
| `POST /api/privacy/erase` | Session plus password | Deletes the account. Needs the typed phrase `DELETE MY ACCOUNT` |

### Companies: in code

| Method and path | Access | Purpose |
| --- | --- | --- |
| `GET /api/health` | Public | Is there a database, reachable and current? 503 if not |
| `GET /api/search?q=&country=&limit=` | Public, 120 per minute | `InstrumentRef[]` |
| `GET /api/companies/[id]/measures`, `GET /api/companies/[id]/questions` | Session, 60 per minute | What a reason can be built on, and questions the figures raise. The whole company is never sent |

### Documents: in code

| Method and path | Access | Purpose |
| --- | --- | --- |
| `GET`, `POST /api/documents` | Session, 20 uploads an hour | List, with how to upload. Upload a PDF as a form (local development) |
| `POST /api/documents/upload-token`, `POST /api/documents/complete` | Session | Give the file's size and get a 30-minute link that sends one PDF of that size straight to private storage, then turn it into a document. `complete` is safe to repeat |
| `POST /api/documents/link` | Session, 20 an hour | Read the PDF behind a link once. Its text is kept, not the file. The same link again gives the same document |
| `GET`, `PATCH /api/documents/[id]` | Session | What it is, a few of its own sentences and questions it can answer. Correct the kind, company, period or date |
| `GET /api/documents/[id]/file`, `DELETE /api/documents/[id]` | Session, own | Download the original, delete |
| `GET`, `POST`, `PUT`, `DELETE /api/documents/[id]/figures` | Session, own | Figures read from an annual report: see them, start reading, save corrections, stop using them. Corrections name rows and printed text, never results |
| `POST /api/documents/[id]/figures/confirm` | Session, own | Put the figures on screen into use, for this person only |

### Admin: in code

| Method and path | Access | Purpose |
| --- | --- | --- |
| `GET /api/admin/kpis` | Business admin | Figures from the ledger and payments |
| `GET /api/admin/customers?q=`, `GET .../[id]` | Business admin | Find a customer |
| `POST /api/admin/customers/[id]/allowance` | Business admin | Adjust usage, with a reason |
| `GET /api/admin/plans`, `PATCH .../plans/[id]`, `PATCH .../prices/[id]`, `PUT .../packs/[id]` | Business admin | Plans, prices, top-ups |
| `GET`, `POST /api/admin/corrections`, `PATCH`, `DELETE .../[id]` | Business admin | Public error log |
| `GET /api/admin/privacy-requests`, `PATCH .../[id]` | Business admin | Answer corrections and grievances |
| `POST /api/admin/test-questions`, `PATCH`, `DELETE .../[id]` | Business admin | Write, judge and delete a test question. `sample` names the sample it started from, so our own figures can be shown beside it. A verdict names the answer it is about: `CONFLICT` when a newer one arrived |
| `POST /api/admin/test-questions/[id]/run` | Business admin, 200 an hour | Answer it now. `UNAVAILABLE` at the daily AI limit |
| `GET /api/admin/system` | Staff engineer | Health of services, jobs and data |
| `POST /api/admin/webhooks/[id]/retry`, `POST .../close` | Staff engineer | Retry a held payment event, or close it with a reason |

### Scheduled: in code

`GET /api/cron/[job]` starts a job. It needs `Authorization: Bearer <CRON_SECRET>`. Names are in [operations.md](operations.md#jobs).

### Copilot, theses and inbox: in code

| Method and path | Access | Purpose |
| --- | --- | --- |
| `POST /api/copilot` | Session, 20 per minute | Ask a question. Streams events |
| `GET /api/copilot/conversations`, `GET`, `DELETE .../[id]` | Session, own | History |
| `GET`, `DELETE /api/runs/[id]` | Session, own | Pick an answer up again, or stop it. `POST /api/copilot/runs/[id]/cancel` does the same for callers that can only POST |
| `POST /api/copilot/diff` | Session, 20 per 10 min | What changed between two filings. With `explain`, AI comments that were checked against both filings |
| `GET`, `POST /api/theses` | Session, 20 new ones an hour | List, create (`ThesisInput`) |
| `GET`, `PATCH`, `DELETE /api/theses/[id]` | Session, own | Read, edit or archive, delete |
| `POST /api/theses/draft` | Session, 15 an hour | A draft from the person's words. Saves nothing |
| `POST /api/theses/[id]/recheck` | Session, own, 20 an hour | Check now |
| `POST /api/whats-new/seen` | Session, 60 per 10 min | Sent by the page once it is on screen: what it showed of each followed company |
| `GET`, `PATCH /api/notifications`, `PATCH .../[id]` | Session, own | Alerts, mark all or one as read |

### Boards: in code

Shapes and limits are in `src/contracts/board.ts`. Every reply that holds a board holds it filled in (`ResolvedBoard`).

| Method and path | Access | Purpose |
| --- | --- | --- |
| `GET /api/boards` | Session, own | Summaries. `?conversation=<id>` gives that conversation's board, or null |
| `POST /api/boards` | Session, 30 an hour | An empty board. `CONFLICT` when the conversation has one, with its id in `details` |
| `GET`, `PATCH`, `DELETE /api/boards/[id]` | Session, own | Read, rename, delete. The conversation stays |
| `POST /api/boards/[id]/operations` | Session, own, 120 per minute | Change it. Needs the version on screen. `CONFLICT` when it is not the newest |
| `POST /api/boards/[id]/undo`, `.../redo` | Session, own, 120 per minute | One version back or forward |
| `GET /api/boards/[id]/share` | Session, own | The link, if any, and what a link made now would show and leave out |
| `POST /api/boards/[id]/share` | Session, own, 30 an hour | Switches the link on. Needs the ids of the blocks that are left out, so nobody shares without being told. The address is in the reply once |
| `DELETE /api/boards/[id]/share` | Session, own | Switches it off for good. A new link gets a new address |
| `POST /api/shared` | Session, 20 an hour | Copies a shared board into the reader's own account |
| `DELETE /api/copilot/plans/[id]` | Session, own | Puts a waiting plan aside. Approving one is `POST /api/copilot` with `plan` |

### Admin lenses: in code

| Method and path | Access | Purpose |
| --- | --- | --- |
| `GET /api/lenses` | Session | Live lenses. `?scope=admin` lists all, for business admins |
| `POST /api/lenses/samples` | Business admin | Makes a draft from a sample guide (201), or names the one already made from it (200) |
| `POST /api/lenses`, `GET .../[id]`, `POST .../[id]/deactivate`, `DELETE .../[id]` | Business admin | Create, read, switch off, delete one that is not live |
| `POST .../[id]/versions`, `.../versions/[versionId]/test`, `.../activate` | Business admin | Draft, test, release or roll back |

## Internal services

Modules call each other through the interfaces in `src/contracts/services.ts`: `FinanceEngine`, `MarketService`, `FilingService`, `BillingService`, `AiService` and `ThesisService`. They are described in [lld.md](lld.md).
