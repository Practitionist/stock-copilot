# ADR-0007: Finance engine and a closed metric registry

- **Status:** Accepted
- **Date:** 2026-12-24

## Context

The model must never do arithmetic, so code has to supply every number. Without one list of metrics, a screen, a prompt or a filter could name one that does not exist, and banks could be scored with formulas that do not apply to them.

## Decision

- One pure module computes every number, with no I/O.
- A closed list of 42 metric keys lives in the contracts. Storage, screener, thesis claims and AI tools all use it.
- Each metric states its unit, plain meaning, and the kinds of company it fits.
- Each value stores its formula version, inputs and statement ids.
- Anything missing gives null and a list. No estimates.
- Lenders get their own metrics. Beneish, Piotroski and Altman do not apply to them.
- Restated statements become new versions. Old ones are kept.
- Scenarios use the user's own assumptions and show ranges.

## Alternatives considered

- **Compute in SQL:** quick, hard to test and version.
- **Let the model compute:** wrong too often, and cannot be audited.
- **Buy ratios from a vendor:** saves work, but we could not show how each was made.

## Consequences

- Adding a metric touches the contract, the engine, tests and docs. That friction is wanted.
- A formula change means recomputing, and may mean a public correction.
- Two assumptions, the discount rate and long-run growth, are judgement. They are always shown.
- No composite score is computed.
