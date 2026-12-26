# ADR-0002: Data licence on every row, and one provider port

- **Status:** Accepted
- **Date:** 2026-12-24

## Context

Displaying Indian market data needs a licence, and scraping NSE, BSE or Yahoo is not allowed. A flag that permits unlicensed data can be left on by mistake, and a beta with real users is still display to others.

## Decision

- Every stored fact has a licence: `PUBLIC`, `COMMERCIAL`, `USER`, `UNLICENSED` or `TEST`.
- `visibleLicences()` decides what each environment may show. Production never shows `UNLICENSED` or `TEST`.
- A computed value takes the strictest licence among its inputs.
- All sources sit behind `MarketDataProvider`, reached only through the router. The router refuses a provider without the right licence or configuration, and gives a reason fit for users.
- SEC EDGAR is the first real source. The India adapter needs a contract reference to run.
- **Ratios a bank prints in its own annual report** are stored as `PUBLIC`, a few figures with their label, page and link and never the text. They are marked as stated by the bank, not worked out by us. For an Indian bank they replace the whole series from a US report, so one series never mixes two rulebooks.
- **Unofficial sources such as Yahoo are not used,** in any environment.
- Coverage comes in phases: our own top 500 in India, rest of NSE, BSE-only, US. US filings are built first because the data is public.
- Company lists are stored in Postgres. Prices are shown to two decimals and use the exchange's official close. A symbol is never guessed.
- The repository holds only a short list of companies, typed by hand. A full list is private and read from `INSTRUMENT_LIST_SOURCE`.

## Alternatives considered

- **Use an unofficial source for a beta:** quick data, wrong rights.
- **Wait for the licence before building:** loses months. US data proves the pipeline now.
- **Only user uploads for India:** useful, and offered, but not enough alone.

## Consequences

- India pages show "Not available" for most numbers until a vendor is signed.
- US prices also need a licensed source.
- The India wire format is assumed and will change.
