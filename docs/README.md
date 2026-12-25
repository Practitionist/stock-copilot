# Documentation

Written in plain English, for an engineer on their first day.

## Start here

1. [Setup](setup/better-auth-and-resend.md): run it on your machine
2. [High-level design](architecture/hld.md), then [low-level design](architecture/lld.md)
3. [Agent design](ai/agent-design.md) and [finance engine](ai/finance-engine.md): the two parts that matter most
4. [Testing](architecture/testing.md)
5. The contracts in `src/contracts`, which every module obeys

## Status words

- **Built** or **in this version:** the code exists. A feature is done when [traceability.md](requirements/traceability.md) names a passing test.
- **In code** or **design:** used in the low-level design and API pages, to show whether files existed at the last update.
- **Switched off:** built, but held behind the regulatory switch.
- **Planned** or **later:** agreed, not started.
- **Target:** a number we aim for, not a result.
- **Unverified:** we have not confirmed it.

If a page and the code disagree, the code is right and the page needs fixing.

## All pages

### Product
- [Feature catalogue](product/feature-catalogue.md)
- [UX flows](product/ux-flows.md)
- [Working together](product/working-together.md): how the business person, the operator and customers use guides and test questions
- [Your first 30 minutes](product/first-30-minutes.md): a one-page start for the business person

### Requirements
- [Functional](requirements/functional.md): what it must do, with ids
- [Non-functional](requirements/non-functional.md): speed, cost, quality, security, access
- [Traceability](requirements/traceability.md): requirement to code to test

### Architecture
- [High-level design](architecture/hld.md)
- [Low-level design](architecture/lld.md)
- [Data model](architecture/data-model.md)
- [API](architecture/api.md)
- [Market data](architecture/market-data.md)
- [Security and privacy](architecture/security-privacy.md)
- [Operations](architecture/operations.md)
- [Testing](architecture/testing.md)
- [Tech stack](architecture/tech-stack.md)

### AI
- [Agent design](ai/agent-design.md)
- [Harness](ai/harness.md)
- [Tools](ai/tools.md)
- [Prompts and lenses](ai/prompts-and-lenses.md)
- [Finance engine](ai/finance-engine.md): every formula
- [Evals](ai/evals.md)
- [Observability](ai/observability.md)
- [Memory and privacy](ai/memory-and-privacy.md)
- [Why not LangGraph, eve, MCP or A2A](ai/why-not.md)

### Diagrams
- [State machines](diagrams/state-machines.md)
- [Sequences](diagrams/sequences.md)
- [Flowcharts](diagrams/flowcharts.md)

### Decisions and setup
- [Architecture Decision Records](adr/README.md)
- [Setup guide](setup/better-auth-and-resend.md)

## What does not belong here

This repository is public. Prices, secrets, account identifiers, licence terms and anyone's personal details stay out of it. `npm run check:public` catches the obvious cases.

## Keeping these pages right

- A change in behaviour changes the page in the same pull request.
- A changed decision gets a new ADR.
- Every Mermaid diagram must parse. State diagrams must match `prisma/schema`.
- Mark what you have not confirmed as unverified.
