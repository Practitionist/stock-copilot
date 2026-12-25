# High-level design

Code under `src/` is the final word on what exists today.

## In one paragraph

One Next.js app runs on Vercel. It talks to one Postgres database on Supabase, which also keeps uploaded files. Pages and route handlers call domain modules under `src/server`. A copilot module calls AI models through a gateway, gathers evidence with typed tools, and checks the draft before anyone sees it. Scheduled jobs bring in filings and statements, compute metrics and re-check theses. There are no other services to run.

## Context

```mermaid
flowchart LR
  I[Investor] --> A
  C[Business admin] --> A
  S[Staff engineer] --> A
  A["Stock Copilot<br/>web app"]
  A --> G["AI model providers<br/>through AI Gateway"]
  SEC["SEC EDGAR<br/>public filings"] --> A
  V["Licensed India vendor<br/>not signed yet"] -.-> A
  A <--> R["Razorpay<br/>payments"]
  A -.-> E["Resend<br/>email, off for now"]
  A --> M["Sentry and Langfuse<br/>monitoring"]
```

Dotted lines are not active today.

## Containers

```mermaid
flowchart TB
  subgraph Vercel
    W["Next.js 16 app<br/>pages, route handlers"]
    J["Workflow and scheduled jobs"]
  end
  subgraph Supabase["Supabase, Mumbai"]
    P[("Postgres<br/>pgvector, full text, trigram")]
    B[("Storage<br/>uploaded documents")]
  end
  Browser --> W
  Browser -->|one-time upload link| B
  W --> P
  W --> B
  W --> GW["AI Gateway"]
  J --> P
  J --> B
  J --> GW
  J --> SEC["SEC EDGAR"]
  RZ["Razorpay"] -->|signed webhook| W
```

| Container | Job | Why |
| --- | --- | --- |
| Next.js app | Everything a user or admin touches | One codebase, one deploy |
| Workflow and schedules | Ingestion, thesis checks, digests, clean-up | Work that is slow or must survive a restart |
| Postgres | All state: facts, passages, runs, ledger, limits | One place to back up and reason about |
| Storage | Original documents | Too big for the database |
| AI Gateway | Model access, fallback, usage | Models change by config, not by code |

## Module boundaries

Each folder in `src/server` owns its tables and exposes an `index.ts`. Other modules import only from that file. The signatures are in `src/contracts/services.ts`.

```mermaid
flowchart TD
  UI["Pages and route handlers"] --> AI["ai"]
  UI --> TH["thesis"]
  UI --> MK["market"]
  UI --> FL["filings"]
  UI --> BL["billing"]
  UI --> PV["privacy"]
  UI --> AU["auth"]
  AI --> MK
  AI --> FL
  AI --> TH
  AI --> BL
  AI --> FN["finance<br/>pure functions"]
  MK --> FN
  TH --> MK
  TH -->|text claims| AI
  JOBS["jobs"] --> MK
  JOBS --> FL
  JOBS --> TH
  JOBS --> BL
  PV --> BL
```

Rules:

- **`finance` is pure.** No database, no network, no environment. It can be tested in milliseconds.
- **`policy.ts` decides, others ask.** No other file reads `SEBI_RA_REGISTRATION`.
- **`env.ts` is the only reader of environment variables** in app code.
- **`contracts` is shared by server and browser.** It holds zod schemas and types, and no logic that needs a server.
- **`ai` and `thesis` need each other.** The thesis module owns state and the number checks. The AI module only reads text for it and returns a result with evidence.

## Request flow

Every API route is built with `route()` in `src/server/lib/route.ts`. In order, it:

1. creates a request id and puts it in the log context;
2. rejects a state-changing request that came from another site;
3. reads the session and checks the role;
4. applies the rate limit, if one is set;
5. validates the body with zod;
6. runs the handler;
7. returns JSON with `cache-control: private, no-store`, or a typed error.

Pages use `requireUser()` and then call the same modules directly. The Next.js proxy is never the only access check.

## Data flow

```mermaid
flowchart LR
  A["Provider<br/>SEC, vendor, upload"] --> B{"Licence allowed<br/>here?"}
  B -->|no| X["Refused, with a reason"]
  B -->|yes| C["Filing and raw statement"]
  C --> D["Normalise and check"]
  D --> E["StatementPeriod<br/>versioned"]
  E --> F["Finance engine"]
  F --> G["MetricValue<br/>with lineage"]
  C --> H["Passages<br/>text and vectors"]
  G --> I["Pages, screener, thesis checks, copilot"]
  H --> I
```

The chain can be walked backwards. A number on screen leads to a `MetricValue`, then to statement ids, then to the filing and its web address.

## Deployment

- **Hosting:** Vercel. See [ADR-0001](../adr/ADR-0001-vercel-hosting-and-durable-jobs.md).
- **Region:** functions, database and files are in Mumbai (`bom1` and `ap-south-1`). Each query from a far region adds a round trip.
- **Environments:** local, preview and production. A preview never uses the production database.
- **Migrations** run before the app version that needs them. They add first and remove later.
- **A merge to `main` deploys to production.** Treat merges as releases.

Details are in [operations.md](operations.md).

## When things fail

| What fails | What the user sees | What the system does |
| --- | --- | --- |
| AI provider down | Facts and passages without prose, or "try again" | Tries the fallback model, then stops. Refunds the run |
| No AI key | `FACTS_ONLY` answers | `aiStatus()` reports why |
| Daily AI budget reached | Figures and passages without prose, not charged | Stops model calls. Everything else works |
| Checker rejects the draft twice | The supported parts, plus a list of what is missing | Trims, and refunds if most of it was removed |
| Database down | "Unavailable, please try again" | Returns 503. Never pretends a write worked |
| SEC refuses or is slow | Older data with its date | Backs off and retries. A 403 stops the job; it is not worked around |
| Document cannot be read | "We could not read this file" and why | An upload is not stored. A shared filing is marked `FAILED` with the reason and tried again after a day |
| Razorpay webhook late | "Payment processing" | Access starts when the webhook arrives. Razorpay retries |
| Server dies during a run | The run shows as failed | The clean-up job fails it after 6 minutes and refunds it |
| Job fails | Nothing, or older data with its date | `JobRun` shows the error to staff |

## Why one app

The modules share one database. Splitting into services would add networks, deploys and failure modes without solving a problem we have. Boundaries are kept by folders and contracts, so a module could move out later if there is a reason.
