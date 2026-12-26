# Data model

Source of truth: `prisma/schema/*.prisma`. The diagrams below are drawn from it and show the main columns, not all of them. `prisma/migrations` creates it all.

## Rules

1. **One migration history** in `prisma/migrations`, applied with `prisma migrate deploy`. No `db push`.
2. **No in-memory fallback.** If Postgres is down, the request fails with `UNAVAILABLE`.
3. **Every fact carries its origin:** source, date and licence. Metrics carry a formula version and the statement ids they came from.
4. **Null means missing, never zero.** A null metric always has a status and a list of what is missing.
5. **Money we charge is an integer** in minor units (paise or cents) with a currency. Prices and holdings are decimals.
6. **User-owned rows have a user id** taken from the session, never from the request.
7. **Some tables are append-only.** Postgres triggers reject updates to `usage_entries` and `consent_records`, except to detach an erased user.
8. **Records we must keep** use "set null" when a user is erased. Everything else is deleted with the user.

Solid lines are foreign keys. `AiRun.conversationId`, `Message.runId`, `BoardVersion.runId`, `ThesisCheck.runId`, `GuidanceItem.chunkId` and `Lens.activeVersionId` are plain id columns without a database constraint, so code must keep them valid.

## Accounts

Better Auth owns these tables. Their names in the database start with `better_auth_`.

```mermaid
erDiagram
  User ||--o{ Session : "userId"
  User ||--o{ Account : "userId"
  User ||--o{ TwoFactor : "userId"
  User {
    String id PK
    String name
    String email UK
    String role
    Boolean onboardingCompleted
    Boolean banned "nullable"
    DateTime createdAt
    Boolean twoFactorEnabled
  }
  Session {
    String id PK
    DateTime expiresAt
    String token UK
    String impersonatedBy "nullable"
    String userId FK
  }
  Account {
    String id PK
    String accountId
    String providerId
    String userId FK
    String password "nullable"
  }
  TwoFactor {
    String id PK
    String secret
    String backupCodes
    Boolean verified
    String userId FK
  }
  Verification {
    String id PK
    String identifier
    String value
    DateTime expiresAt
  }
  RateLimit {
    String id PK
    String key UK
    Int count
    BigInt lastRequest
  }
```

`User.creditBalance` and `User.planTier` are unused. The allowance is in `CreditGrant` and the plan in `Subscription`. `RateLimit` is shared by Better Auth and our own route limits.

## Market data

```mermaid
erDiagram
  Instrument ||--o{ PriceBar : "instrumentId"
  Instrument ||--o{ StatementPeriod : "instrumentId"
  Instrument ||--o{ MetricValue : "instrumentId"
  Instrument ||--o{ ShareholdingPeriod : "instrumentId"
  Instrument ||--o{ CorporateEvent : "instrumentId"
  Instrument {
    String id PK
    String exchange
    String symbol
    String name
    String country
    String currency
    String isin "nullable"
    String cik "nullable"
    String sector "nullable"
    EntityType entityType
    Int phase
    Boolean coverage
  }
  PriceBar {
    String instrumentId PK, FK
    DateTime date PK
    Decimal open
    Decimal high
    Decimal low
    Decimal close
    Decimal adjClose
    BigInt volume
    String source
    DataLicence licence
  }
  StatementPeriod {
    String id PK
    String instrumentId FK
    StatementBasis basis
    PeriodType periodType
    DateTime periodEnd
    String currency
    Json items
    Json integrity
    String source
    DataLicence licence
    String filingId FK "nullable"
    Int version
    String supersededById "nullable"
  }
  MetricValue {
    String id PK
    String instrumentId FK
    String key
    PeriodType periodType
    DateTime periodEnd
    Float value "nullable"
    MetricStatus status
    Json missing
    String formulaVersion
    Json inputs
    Boolean isLatest
  }
  ShareholdingPeriod {
    String instrumentId PK, FK
    DateTime periodEnd PK
    Float promoterPct "nullable"
    Float promoterPledgedPct "nullable"
    String source
    DataLicence licence
  }
  CorporateEvent {
    String id PK
    String instrumentId FK
    String type
    String title
    DateTime date
    String source
    DataLicence licence
  }
  FxRate {
    String pair PK
    DateTime date PK
    Decimal rate
    String source
    DataLicence licence
  }
```

- **`Instrument.id`** is `EXCHANGE:SYMBOL`, for example `NSE:TCS`. `phase` is 1 (top 500 India), 2 (rest of NSE), 3 (BSE-only) or 4 (US). `coverage` turns true when the first statement is stored.
- **`StatementPeriod`** is one company, basis, period type, end date and version. A restatement is a **new row**, and the old row points to it through `supersededById`. See [statement versioning](lld.md#statement-versioning).
- **`MetricValue`** is the only table the screener and thesis checks read. One value per company, key, period type and period end.

## Documents

```mermaid
erDiagram
  Instrument |o--o{ Filing : "instrumentId"
  User |o--o{ Filing : "ownerUserId"
  Filing ||--o{ DocumentChunk : "filingId"
  Instrument ||--o{ GuidanceItem : "instrumentId"
  Filing ||--o{ GuidanceItem : "filingId"
  Filing {
    String id PK
    String instrumentId FK "nullable"
    String ownerUserId FK "nullable"
    String type
    String form "nullable"
    String title
    DateTime filedAt "nullable"
    String externalId "nullable"
    String storageKey "nullable"
    String contentHash "nullable"
    String source
    DataLicence licence
    FilingStatus status
    String error "nullable"
  }
  DocumentChunk {
    String id PK
    String filingId FK
    Int ordinal
    Int page "nullable"
    String section "nullable"
    String text
    Int tokenCount
    tsvector tsv "nullable"
    vector embedding "nullable"
    String embeddingModel "nullable"
  }
  GuidanceItem {
    String id PK
    String instrumentId FK
    String filingId FK
    String topic
    String quote
    String chunkId
    String metricKey "nullable"
    Float targetLow "nullable"
    Float targetHigh "nullable"
    String targetPeriod "nullable"
    DateTime dueDate "nullable"
    String status
    Json resolution "nullable"
  }
```

- **`ownerUserId`** set means a private upload with licence `USER`. Null means shared.
- **`sourceUrl`** on a private document is the link it was read from. `storageKey` is then empty: we hold its text, not the file. It is fetched again and kept only when its figures are checked against the page.
- **`companyName`** is what the document says, so a company that is not in our list works too. **`opening`** is what is shown first.
- **`said`** holds what the document promises and reports, with pages. It is read again when its version is old, and goes with the document.
- **`warnings`** holds what an annual report says about things people look at twice, with pages. It is found again when its version is old, and goes with the document.
- **`(source, externalId)`** is unique, so the same SEC filing cannot be stored twice.
- **`DocumentChunk.tsv`** is generated by Postgres from section and text, with a GIN index. `embedding` has 1,536 dimensions and an HNSW cosine index.

## Copilot and lenses

```mermaid
erDiagram
  User ||--o{ Conversation : "userId"
  Conversation ||--o{ Message : "conversationId"
  User |o--o{ AiRun : "userId"
  Instrument |o--o{ AiRun : "instrumentId"
  AiRun ||--o{ AiRunStep : "runId"
  Conversation ||--o| Board : "conversationId"
  User ||--o{ Board : "userId"
  Board ||--o{ BoardVersion : "boardId"
  Board ||--o| BoardShare : "boardId"
  Lens ||--o{ LensVersion : "lensId"
  Lens |o--o{ TestQuestion : "lensId"
  Instrument ||--o{ TestQuestion : "instrumentId"
  AiRun |o--o{ TestQuestion : "runId"
  Conversation {
    String id PK
    String userId FK
    String title
    String instrumentId "nullable"
  }
  Message {
    String id PK
    String conversationId FK
    String role
    Json content
    String runId "nullable"
  }
  Board {
    String id PK
    String userId FK
    String conversationId UK
    String title
    Int version "the one on screen"
    Int lastVersion
  }
  BoardShare {
    String boardId PK
    String tokenHash UK
    String title
    Int version
    Json state
    DateTime expiresAt
    DateTime createdAt
  }
  BoardVersion {
    String boardId PK
    Int version PK
    Int parent "nullable, undo goes there"
    String by "PERSON or COPILOT"
    String runId "nullable"
    Json operations
    Json state "requests, never figures"
  }
  AiRun {
    String id PK
    String userId FK "nullable"
    RunKind kind
    RunStatus status
    String instrumentId FK "nullable"
    String idempotencyKey UK "nullable"
    Json input
    Json evidence
    Json output "nullable"
    Json validation "nullable"
    String modelId "nullable"
    Json promptRefs
    Int costMicroUsd
    Int latencyMs "nullable"
    String requestId "nullable"
  }
  AiRunStep {
    String id PK
    String runId FK
    Int ordinal
    String type
    String name
    Int durationMs "nullable"
  }
  Lens {
    String id PK
    String slug UK
    String title
    String activeVersionId UK "nullable"
  }
  TestQuestion {
    String id PK
    String question
    String mustCover
    String instrumentId FK
    String lensId FK "nullable"
    Json answer "nullable"
    String answeredWith "nullable"
    DateTime answeredAt "nullable"
    String runId FK "nullable"
    DateTime runningSince "nullable"
    String verdict "GOOD, NEEDS_WORK or null"
    String note "nullable"
    String previousVerdict "nullable"
    String previousNote "nullable"
  }
  LensVersion {
    String id PK
    String lensId FK
    Int version
    String body
    LensVersionStatus status
    Json evalReport "nullable"
    String createdBy
  }
```

- **`AiRun`** is the audit record: input, evidence, output, validation result, model, prompt versions, tokens, cost and time. When a user is erased the row stays without the user id if it must be retained.
- **`TestQuestion`** is a staff question with its latest answer and verdict. A new answer moves the verdict to `previousVerdict`. It holds no user id, and its `AiRun` has none, so erasing an account leaves it. Row level security is on.
- **`LensVersion`** rows are never edited. Going live means pointing `Lens.activeVersionId` at a `PASSED` version.

## Thesis tracker

```mermaid
erDiagram
  User ||--o{ Thesis : "userId"
  Instrument ||--o{ Thesis : "instrumentId"
  Thesis ||--o{ ThesisClaim : "thesisId"
  ThesisClaim ||--o{ ThesisCheck : "claimId"
  Thesis {
    String id PK
    String userId FK
    String instrumentId FK
    String title
    String summary
    ThesisStatus status
    DateTime lastCheckedAt "nullable"
  }
  ThesisClaim {
    String id PK
    String thesisId FK
    Int ordinal
    String text
    String kind
    String metricKey "nullable"
    String operator "nullable"
    Float threshold "nullable"
    PeriodType periodType "nullable"
    String status
  }
  ThesisCheck {
    String id PK
    String claimId FK
    String triggerKey
    String result
    Float observed "nullable"
    String explanation
    Json evidence
    String runId "nullable"
    DateTime checkedAt
  }
```

`(claimId, triggerKey)` is unique. This is what makes a re-check safe to repeat.

## Workspace

```mermaid
erDiagram
  User ||--o| UserPreference : "userId"
  User ||--o{ CompanyLook : "userId"
  Instrument ||--o{ CompanyLook : "instrumentId"
  User ||--o{ Watchlist : "userId"
  Watchlist ||--o{ WatchlistItem : "watchlistId"
  Instrument ||--o{ WatchlistItem : "instrumentId"
  User ||--o{ InvestorPortfolio : "userId"
  InvestorPortfolio ||--o{ Holding : "portfolioId"
  Instrument ||--o{ Holding : "instrumentId"
  User ||--o{ SavedScreen : "userId"
  User ||--o{ Notification : "userId"
  UserPreference {
    String userId PK, FK
    String market
    String explainLevel
    String baseCurrency
    Boolean digest
    String theme
  }
  CompanyLook {
    String userId PK
    String instrumentId PK
    Json state
    DateTime visitAt
    Json before
  }
  Watchlist {
    String id PK
    String userId FK
    String name
  }
  WatchlistItem {
    String watchlistId PK, FK
    String instrumentId PK, FK
    DateTime addedAt
  }
  InvestorPortfolio {
    String id PK
    String userId FK
    String name
  }
  Holding {
    String id PK
    String portfolioId FK
    String instrumentId FK
    Decimal quantity
    Decimal avgCost
  }
  SavedScreen {
    String id PK
    String userId FK
    String name
    Json query
  }
  Notification {
    String id PK
    String userId FK
    String type
    String title
    String href
    String severity
    String dedupeKey
    DateTime readAt "nullable"
  }
```

A company with holdings cannot be deleted (`onDelete: Restrict`). `(userId, dedupeKey)` stops the same alert being sent twice.

## Billing

```mermaid
erDiagram
  Plan ||--o{ PlanPrice : "planId"
  User ||--o{ Subscription : "userId"
  Plan ||--o{ Subscription : "planId"
  PlanPrice ||--o{ Subscription : "priceId"
  User ||--o{ CreditGrant : "userId"
  User ||--o{ UsageEntry : "userId"
  CreditGrant ||--o{ UsageEntry : "grantId"
  User |o--o{ Payment : "userId"
  Plan {
    String id PK
    String name
    Int rank
    Int quickPerMonth
    Int deepPerMonth
    Int thesisLimit
    Boolean active
  }
  PlanPrice {
    String id PK
    String planId FK
    String interval
    String currency
    Int amountMinor
    String razorpayPlanId "nullable"
    Boolean active
  }
  Subscription {
    String id PK
    String userId FK
    String planId FK
    String priceId FK
    SubscriptionStatus status
    String razorpayId UK "nullable"
    DateTime currentPeriodStart "nullable"
    DateTime currentPeriodEnd "nullable"
    Boolean cancelAtPeriodEnd
  }
  TopupPack {
    String id PK
    UsageUnit unit
    Int quantity
    Int amountMinor
    Int validDays
    Boolean active
  }
  CreditGrant {
    String id PK
    String userId FK
    UsageUnit unit
    Int amount
    Int remaining
    String source
    String idempotencyKey UK
    DateTime startsAt
    DateTime expiresAt "nullable"
  }
  UsageEntry {
    String id PK
    String userId FK
    String grantId FK
    Int delta
    String kind
    String runId "nullable"
    String idempotencyKey UK
    String reason "nullable"
    String actorId "nullable"
  }
  Payment {
    String id PK
    String userId FK "nullable"
    String purpose
    String refId
    String razorpayOrderId UK "nullable"
    String razorpayPaymentId UK "nullable"
    Int amountMinor
    String currency
    String status
  }
  WebhookEvent {
    String id PK
    String provider
    String type
    Json payload
    DateTime processedAt "nullable"
    String error "nullable"
  }
```

- **`CreditGrant`** is a bucket of usage from a plan, the free tier, a top-up or an admin. **`UsageEntry`** records every change to it. `remaining = amount + sum(delta)`, checked nightly.
- The database rejects `remaining` below 0 or above `amount`, a zero `delta`, and a payment of 0 or less.
- **`UsageUnit`** is `QUICK` or `DEEP`.
- **`Payment`** survives account deletion without the user id.

## Privacy, audit and publishing

```mermaid
erDiagram
  User |o--o{ ConsentRecord : "userId"
  User |o--o{ PrivacyRequest : "userId"
  User ||--o| Nominee : "userId"
  ConsentRecord {
    String id PK
    String userId FK "nullable"
    String purpose
    String noticeVersion
    Boolean granted
    DateTime createdAt
  }
  PrivacyRequest {
    String id PK
    String userId FK "nullable"
    String type
    String status
    String details "nullable"
    Json outcome "nullable"
    DateTime dueAt
    DateTime completedAt "nullable"
  }
  Nominee {
    String id PK
    String userId FK, UK
    String name
    String contact
  }
  AuditLog {
    String id PK
    String actorId "nullable"
    String action
    String target "nullable"
    String reason "nullable"
    String requestId "nullable"
    DateTime createdAt
  }
  JobRun {
    String id PK
    String name
    String status
    Json counts
    String error "nullable"
    DateTime startedAt
    DateTime finishedAt "nullable"
  }
  Correction {
    String id PK
    String title
    String affected "nullable"
    DateTime occurredAt
    DateTime fixedAt "nullable"
    Boolean published
  }
  ModelPortfolio {
    String id PK
    String title
    String methodology
    Boolean published
    Json constituents
  }
```

`ModelPortfolio` may be used only when the policy switch allows it. Nothing else reads it.

## What the migration adds to the schema

Prisma cannot describe everything, so `0001_init` holds a few parts written by hand:

- the `vector` and `pg_trgm` extensions;
- `document_chunks.tsv`, a generated column, and the HNSW index on `embedding`. The schema lists both in the nearest form Prisma knows, so a later `prisma migrate dev` does not try to remove them;
- the checks on grants, ledger entries and payments, and the triggers that keep two tables append-only.

`prisma.config.ts` refuses a remote database unless `ALLOW_REMOTE_MIGRATION=true` is set for that one command.
