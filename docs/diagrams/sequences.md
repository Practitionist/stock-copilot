# Sequence diagrams

## Copilot answer

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant R as POST /api/copilot
  participant A as AI module
  participant B as Billing
  participant T as Tools
  participant M as Model
  participant V as Checker
  U->>R: question, idempotency key
  R->>R: session, input, rate limit
  R->>A: ask
  A->>A: seen this key before? replay it
  A->>A: create AiRun, policy gate
  A-->>U: started
  alt declined
    A-->>U: done, DECLINED, not charged
  else no key, no consent or no budget
    A-->>U: done, FACTS_ONLY, not charged
  else allowed
    A->>B: debit one answer
    loop up to 8 steps
      A->>M: instructions, question, evidence so far
      M-->>A: tool calls
      A->>T: run tools
      T-->>A: facts and passages with ids
      A-->>U: progress
    end
    M-->>A: draft with citations
    A->>V: check numbers, quotes, citations, advice
    opt check fails
      A-->>U: progress, repairing
      A->>M: draft plus problems
      M-->>A: corrected draft
      A->>V: check again
      V-->>A: remove what still fails
    end
    A->>A: store answer, evidence, cost
    opt most was removed, or it failed
      A->>B: refund
    end
    A-->>U: done, checked answer
  end
```

## Deep memo

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant A as AI module
  participant P as Planner
  participant W as Workers, up to 5
  participant S as Writer
  participant V as Checker
  U->>A: deep question
  A->>A: gate, consent, budgets, debit
  A->>P: split by evidence
  P-->>A: 2 to 5 tasks
  A-->>U: progress, planning
  par each task at the same time
    A->>W: one task, tools, shared ledger
    W-->>A: findings with citations, gaps
  end
  A-->>U: progress, reading
  Note over A,W: a failed worker becomes a gap, the memo goes on
  A->>S: findings and their evidence
  S-->>A: memo draft
  A->>V: check
  V-->>A: pass, or repair once and trim
  A->>A: store run and steps
  A-->>U: done
```

## Filing to thesis alert

```mermaid
sequenceDiagram
  autonumber
  participant J as Scheduled job
  participant SEC as Provider
  participant M as Market
  participant F as Filings
  participant E as Finance engine
  participant T as Thesis
  participant AI as AI module
  actor U as User
  J->>M: refresh one company
  M->>SEC: new filings and statements
  SEC-->>M: data with source
  M->>M: store versions, link restatements
  M->>E: compute metrics
  E-->>M: values with lineage
  J->>F: fetch, split and index the filing
  J->>T: recheckForInstrument(company, filing id)
  T->>M: latest metrics
  T->>T: compare number claims
  opt text claims
    T->>F: search the new filing
    T->>AI: does this support the claim?
    AI-->>T: verdict with exact quotes, checked by code
  end
  T->>T: insert checks, once per claim and trigger
  alt status changed
    T->>U: one inbox alert with evidence
  else no change
    T->>T: update last checked time
  end
```

## Purchase

Works in Razorpay test mode. Real sales are blocked by the policy switch.

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant A as POST /api/billing/checkout
  participant RZ as Razorpay
  participant W as POST /api/billing/webhook
  participant DB as Postgres
  U->>A: price or pack, idempotency key
  A->>A: canSellPlans?
  alt not allowed
    A-->>U: REGULATORY_GATE, nothing charged
  else allowed
    A->>DB: Payment CREATED
    A->>RZ: create order or subscription
    A-->>U: order for the checkout window
    U->>RZ: pays
    RZ-->>U: "Payment received"
    U->>A: poll payments, shows "processing"
    RZ->>W: signed event
    W->>W: check signature on the raw body
    W->>DB: store event once
    W->>DB: lock, compare amount, CAPTURED
    W->>DB: grant plan or top-up, add notice
    W-->>RZ: 200
    U->>A: poll again, access is on
  end
  Note over RZ,W: a repeat of the event changes nothing
```

## Sign-in

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant L as Login page
  participant BA as Better Auth
  participant DB as Postgres
  U->>L: email and password
  L->>BA: sign in
  BA->>DB: count attempts for this account and address
  alt too many
    BA-->>U: wait 15 minutes
  else fine
    BA->>DB: read hash, old format still works
    alt wrong
      BA-->>U: same message for unknown email or wrong password
    else right, two-factor off
      BA->>DB: create session
      BA-->>U: cookie, go to home
    else right, two-factor on
      BA-->>U: ask for the code
      U->>BA: authenticator or backup code
      BA->>DB: create session
      BA-->>U: cookie, go to role's home
    end
  end
  Note over U,DB: staff without two-factor get investor access only
```
