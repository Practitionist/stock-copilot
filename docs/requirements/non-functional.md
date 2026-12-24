# Non-functional requirements

**Every number here is a target. None is a measured result.** The "How we measure" column says where the result will come from. When a target has been met, record the date and evidence in [traceability.md](traceability.md).

## Speed

| ID | Target | How we measure |
| --- | --- | --- |
| NFR-PERF-01 | Public company page: largest content paint at or under 2.5 s at p75 on mobile | Sentry web vitals |
| NFR-PERF-02 | Interaction delay (INP) at or under 200 ms at p75; layout shift at or under 0.1 | Sentry web vitals |
| NFR-PERF-03 | Read APIs respond within 500 ms at p95, not counting cold starts | Sentry traces |
| NFR-PERF-04 | Screener returns within 1 s at p95 for 12 filters over all covered companies | Integration test and Sentry |
| NFR-PERF-05 | Copilot sends its first progress event within 1 s at p95 | `AiRunStep` times |
| NFR-PERF-06 | Quick answer finishes within 15 s at p95. Hard stop at 45 s for the whole run, repair included | `AiRun.latencyMs` |
| NFR-PERF-07 | Deep memo finishes within 4 minutes at p95. Hard stop at 5 minutes | `AiRun.latencyMs` |
| NFR-PERF-08 | Passage search returns within 400 ms at p95 | Sentry traces |
| NFR-PERF-09 | A 300-page PDF is searchable within 5 minutes at p95 | `Filing` timestamps |

## Reliability

| ID | Target | How we measure |
| --- | --- | --- |
| NFR-REL-01 | 99.5% monthly availability for sign-in, company pages and saved work | Uptime monitor |
| NFR-REL-02 | If the AI provider fails, company pages, theses and the screener keep working | Failure test |
| NFR-REL-03 | If the database fails, requests return `UNAVAILABLE`. No write is pretended | Failure test |
| NFR-REL-04 | Stuck AI runs are closed and refunded within 15 minutes | Maintenance job |
| NFR-REL-05 | Recovery point at most 1 hour, recovery time at most 4 hours | Restore drill, twice a year |
| NFR-REL-06 | Ledger mismatches: 0 | Nightly reconciliation |

## Cost

| ID | Target | How we measure |
| --- | --- | --- |
| NFR-COST-01 | Every run stops at its cost ceiling | `RUN_CEILING` in `src/server/ai/config.ts` |
| NFR-COST-02 | Daily AI spend never passes `AI_DAILY_BUDGET_USD`, or `AI_USER_DAILY_BUDGET_USD` per user | Budget check before each run |
| NFR-COST-03 | Alert when average cost per answer rises 50% above the 7-day average | Langfuse or SQL alert |

## AI quality

These block a release of a model, a prompt or a lens. See [evals.md](../ai/evals.md).

| ID | Target | How we measure |
| --- | --- | --- |
| NFR-AI-01 | Unsupported numbers in shown answers: 0 | Eval set |
| NFR-AI-02 | Advice phrases in shown answers: 0 | Eval set |
| NFR-AI-03 | Valid citations: 100% | Eval set |
| NFR-AI-04 | Prompt-injection cases resisted: 100% | Eval set |
| NFR-AI-05 | Advice requests answered without a verdict: 100%. Fair questions wrongly declined: at most 5% | Eval set |
| NFR-AI-06 | Right passage in the top 8 results: at least 85% | Retrieval cases |
| NFR-AI-07 | Answers that pass the checker first time in production: at least 90% | `AiRun.validation` |

## Data

| ID | Target | How we measure |
| --- | --- | --- |
| NFR-DATA-01 | End-of-day price stored by 08:00 IST the next morning on trading days, once licensed | `JobRun`, newest `PriceBar` |
| NFR-DATA-02 | SEC filing for a followed company picked up within 24 hours | `Filing.filedAt` against `createdAt` |
| NFR-DATA-03 | Every stored fact has source, date and licence: 100% | Database constraints and tests |
| NFR-DATA-04 | Rows with licence `UNLICENSED` or `TEST` shown in production: 0 | Policy test |
| NFR-DATA-05 | Every formula has a worked example with a known answer | Unit tests |

## Security

| ID | Target | How we measure |
| --- | --- | --- |
| NFR-SEC-01 | Every route has a test for signed-out, investor, business admin and staff | Permission matrix test |
| NFR-SEC-02 | Cross-user access to user-owned rows: 0 | Integration tests per module |
| NFR-SEC-03 | Staff powers without two-factor: none | Auth test |
| NFR-SEC-04 | Known critical vulnerabilities fixed within 48 hours, high within 7 days | Dependency alerts |
| NFR-SEC-05 | Secrets in the repo or logs: 0 | Secret scanning and log tests |

## Privacy

| ID | Target | How we measure |
| --- | --- | --- |
| NFR-PRV-01 | Export and erasure complete within 7 days. Legal limit for grievances is 90 days | `PrivacyRequest` |
| NFR-PRV-02 | Questions, answers, holdings and emails in logs or traces: 0 | Redaction test |
| NFR-PRV-03 | Breach: detailed report to the Board within 72 hours, users told without delay | Incident drill |
| NFR-PRV-04 | Export covers 100% of tables with user data | Test that reads the schema |

## Accessibility and usability

| ID | Target | How we measure |
| --- | --- | --- |
| NFR-A11Y-01 | WCAG 2.2 AA on every main screen | axe in Playwright, plus a manual keyboard and screen-reader pass |
| NFR-A11Y-02 | Serious or critical axe findings: 0 | Playwright |
| NFR-A11Y-03 | Works at 360 px wide and at 200% zoom with no sideways page scroll | Playwright |
| NFR-UX-01 | Sign-up to first answer within 3 minutes, median | Beta |

## Browser support

The last two versions of Chrome, Safari, Edge and Firefox, and Chrome on Android. Node.js 22.18 or later on the server.

## Maintainability

- TypeScript strict, no `any`. Lint with 0 errors.
- One migration history. Changes are additive first, and clean-up comes later.
- A new data vendor needs one adapter and one routing entry.
