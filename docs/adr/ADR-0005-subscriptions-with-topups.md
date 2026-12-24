# ADR-0005: Subscriptions with top-ups, on an append-only ledger

- **Status:** Accepted
- **Date:** 2026-12-24

## Context

Credits that never expire suit rare use, and make people hesitate before asking. This product is used all year. SEBI's rules cap advance fees at one year for registered analysts.

## Decision

- Sell monthly and yearly plans: Free, Plus and Pro. Each has a monthly allowance and a number of tracked theses.
- Sell top-ups that expire within 365 days.
- Usage is held in grants. A debit takes from the soonest to expire, and each change is an append-only entry.
- One lock per user makes changes happen in turn. The database also refuses a negative balance.
- Only a verified webhook grants paid access.
- Plans and prices are rows in the database, not code.

## Alternatives considered

- **Credits only:** simple, poor fit for a year-long service.
- **Unlimited plans:** easy to sell, open-ended AI cost.
- **Pay per answer:** fair, but makes people count.

## Consequences

- Income is easier to plan, and heavy use is capped.
- Month boundaries, renewals, upgrades and refunds need careful code and tests.
- No lifetime or multi-year deals.
- Prices are not written in this repo.
