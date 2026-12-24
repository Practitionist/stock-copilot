# ADR-0004: One regulatory switch, tool now and ready to register

- **Status:** Accepted
- **Date:** 2026-12-24

## Context

This is a research tool, not advice: it gives no buy or sell calls, no target prices and no position sizes. SEBI's Research Analyst rules reach wider than that. A research report includes any opinion concerning securities that provides a basis for an investment decision. Statistical summaries of financial data are excluded. Paid AI memos and composite scores may fall inside.

## Decision

- Run as a research tool now, and keep the features that look most like research behind one switch.
- The switch is `SEBI_RA_REGISTRATION`, read only by `src/server/policy.ts`.
- Without it: no sales in production, no charge for deep memos, no model portfolios.
- **Recommendations stay off in every mode.** The value is a constant, not a setting.
- Work as if registered where it is cheap: run records, AI disclosure, staff audit log, public method.

## Alternatives considered

- **Launch and rely on a disclaimer:** cheap, and a disclaimer does not change what a thing is.
- **Register before building:** safest, but slow, and the product would be unproven.
- **Drop AI memos:** removes risk and most of the value.

## Consequences

- Nothing can be sold in production until the switch is set.
- Features check one file, so the rule is easy to audit.
- Some costs come early, such as keeping records.
