# State machines

Every state here is a real value in `prisma/schema`. If a state is added there, add it here. Subscription, payment, documents, quick answers and erasure follow code that exists. The others follow the schema and design. `QUEUED` and `VALIDATING` are allowed by the schema, but the current copilot goes from `RUNNING` straight to a final state.

## Subscription

`Subscription.status`

```mermaid
stateDiagram-v2
  [*] --> PENDING: monthly checkout started
  [*] --> ACTIVE: yearly payment captured
  PENDING --> ACTIVE: first charge webhook
  PENDING --> EXPIRED: abandoned for 7 days
  PENDING --> CANCELLED: cancelled at the gateway
  ACTIVE --> ACTIVE: renewal charged
  ACTIVE --> PAST_DUE: renewal not paid
  PAST_DUE --> ACTIVE: paid later
  PAST_DUE --> EXPIRED: 3 days of grace over
  ACTIVE --> CANCELLED: user cancels
  PAST_DUE --> CANCELLED: user cancels
  CANCELLED --> EXPIRED: paid period ends
  ACTIVE --> EXPIRED: upgraded, refunded or period ended
  EXPIRED --> [*]
```

- `CANCELLED` still has access until `currentPeriodEnd`.
- For a monthly plan, a user's cancellation first sets `cancelAtPeriodEnd`. The status changes when Razorpay confirms.
- The free plan has no subscription row.

## Payment

`Payment.status`

```mermaid
stateDiagram-v2
  [*] --> CREATED: checkout
  CREATED --> CAPTURED: verified webhook, amount matches
  CREATED --> SUPERSEDED: newer checkout opened
  CREATED --> HELD: paid, but the plan rules no longer allow it
  SUPERSEDED --> HELD: paid anyway
  HELD --> REFUNDED: staff refund
  CREATED --> FAILED: payment failed
  FAILED --> CAPTURED: retry on the same order works
  CAPTURED --> REFUNDED: full refund
  CREATED --> REFUNDED: refund event arrives first
  FAILED --> REFUNDED: refund event arrives first
  REFUNDED --> [*]
```

A refund that arrives before the capture stops the later capture from granting anything. A partial refund does not change the status. It is held for a person to decide.

## AI run

`AiRun.status`

```mermaid
stateDiagram-v2
  [*] --> QUEUED
  [*] --> RUNNING: quick answer
  RUNNING --> DECLINED: policy gate, before any cost
  QUEUED --> RUNNING
  RUNNING --> VALIDATING: draft ready
  VALIDATING --> RUNNING: first failure, repair once
  VALIDATING --> SUCCEEDED: all checks pass
  VALIDATING --> TRIMMED: unsupported parts removed
  QUEUED --> CANCELLED
  RUNNING --> CANCELLED: user stops
  VALIDATING --> CANCELLED
  RUNNING --> FAILED: error, limit or lost server
  VALIDATING --> FAILED
  SUCCEEDED --> [*]
  TRIMMED --> [*]
  DECLINED --> [*]
  FAILED --> [*]
  CANCELLED --> [*]
```

`FAILED` and `CANCELLED` are refunded. `TRIMMED` is refunded when most of the answer was removed. `DECLINED` is never charged.

## Thesis

`Thesis.status`

```mermaid
stateDiagram-v2
  [*] --> DRAFT: saved
  DRAFT --> INTACT: first check, reasons hold
  DRAFT --> WATCH: first check, a reason is weakening
  DRAFT --> BROKEN: first check, a reason is broken
  INTACT --> WATCH
  INTACT --> BROKEN
  WATCH --> INTACT
  WATCH --> BROKEN
  BROKEN --> WATCH
  BROKEN --> INTACT
  DRAFT --> ARCHIVED: user archives
  INTACT --> ARCHIVED
  WATCH --> ARCHIVED
  BROKEN --> ARCHIVED
  ARCHIVED --> DRAFT: user restores, checked again
```

The status comes from the claims. If nothing could be checked, it does not change.

`ThesisClaim.status`

```mermaid
stateDiagram-v2
  [*] --> UNCHECKED
  UNCHECKED --> HOLDS
  UNCHECKED --> WEAKENING
  UNCHECKED --> BROKEN
  UNCHECKED --> NO_DATA
  HOLDS --> WEAKENING
  HOLDS --> BROKEN
  WEAKENING --> HOLDS
  WEAKENING --> BROKEN
  BROKEN --> WEAKENING
  BROKEN --> HOLDS
  NO_DATA --> HOLDS: data arrives
  NO_DATA --> WEAKENING: data arrives
  NO_DATA --> BROKEN: data arrives
  HOLDS --> NO_DATA: value withdrawn
```

Missing data gives `NO_DATA`, never `BROKEN`.

## Document ingestion

`Filing.status`

```mermaid
stateDiagram-v2
  [*] --> DISCOVERED: found or uploaded
  DISCOVERED --> FETCHING: job starts
  FETCHING --> PARSED: text extracted
  PARSED --> INDEXED: passages stored and searchable
  FETCHING --> INDEXED: read and stored in one step
  FETCHING --> DISCOVERED: server lost, reset after an hour
  FETCHING --> FAILED: missing, refused or unreadable
  PARSED --> FAILED: indexing failed
  FAILED --> FETCHING: retry
  INDEXED --> [*]
```

Today a shared filing goes from `FETCHING` straight to `INDEXED`, so `PARSED` is not used yet. An upload is read during the request and saved as `INDEXED`. If it cannot be read, no row is made.

`FAILED` always has a reason in `Filing.error`. A filing can be `INDEXED` without vectors when there is no AI key. Word search still works.

## Lens release

`LensVersion.status`. Being live is separate: it means `Lens.activeVersionId` points at this version.

```mermaid
stateDiagram-v2
  [*] --> DRAFT: new version saved
  DRAFT --> TESTING: test requested
  TESTING --> PASSED: static checks and cases pass
  TESTING --> FAILED: any gate fails
  FAILED --> [*]: write a new version
  state PASSED {
    [*] --> NotLive
    NotLive --> Live: business admin activates
    Live --> NotLive: another version activated or rolled back
  }
```

`NotLive` and `Live` are not database states. A version's text never changes. To fix a failed one, save a new version.

## Account deletion request

`PrivacyRequest.status`, for type `ERASURE`

```mermaid
stateDiagram-v2
  [*] --> IN_PROGRESS: self-service, password confirmed
  IN_PROGRESS --> COMPLETED: deleted, report stored
  IN_PROGRESS --> IN_PROGRESS: outside service failed, user can try again
  COMPLETED --> [*]
```

Self-service deletion skips `RECEIVED`. Requests handled by a person (`CORRECTION`, `GRIEVANCE`) use all the states:

```mermaid
stateDiagram-v2
  [*] --> RECEIVED
  RECEIVED --> IN_PROGRESS
  RECEIVED --> CANCELLED: user withdraws it
  IN_PROGRESS --> COMPLETED
  IN_PROGRESS --> REJECTED: with a reason
  IN_PROGRESS --> CANCELLED
  COMPLETED --> [*]
  REJECTED --> [*]
  CANCELLED --> [*]
```

If an outside service fails during deletion, the row stays `IN_PROGRESS` and the account still exists. Staff should watch for old rows in that state.
