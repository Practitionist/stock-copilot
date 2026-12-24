# ADR-0008: Visible memory only, and data rights built in

- **Status:** Accepted
- **Date:** 2026-12-24

## Context

A copilot that remembers is useful. India's Digital Personal Data Protection Act gives people rights over what is remembered, and most duties start in May 2027. Learning habits automatically is profiling, and moves towards personal advice.

## Decision

- Remember only what the user saves or confirms: theses, watchlists, holdings, preferences and conversations.
- No hidden profile, and no inferred traits.
- Portfolio is used only when the user ticks it for that question, as weights.
- Build the privacy centre now: see, download, correct, delete, withdraw consent, nominate, complain.
- Consent is recorded per purpose, append-only, with the notice version.
- One inventory lists every table with user data. Export and erasure both use it.
- What outlives an account, and for how long, is in one file.
- Questions, answers and holdings do not go to monitoring tools.

## Alternatives considered

- **Automatic memory:** convenient. Tracked as an issue. It needs separate opt-in consent.
- **No memory:** simplest, and removes the reason to return.
- **Wait until 2027:** adding deletion later is harder than building it in.

## Consequences

- The copilot will sometimes ask for something it could have guessed.
- Each new table with user data must be added to the inventory.
- Download is our choice, not a named right.
