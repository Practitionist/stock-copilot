# Testing

## Layers

| Layer | Where | Runs with | Covers |
| --- | --- | --- | --- |
| Unit | `*.test.ts` next to the code | `npm test` | Formulas, validator, date rules, policy, parsers. No network, no database |
| Integration | `tests/integration/*.test.ts` | `npm run test:integration` | Ledger under parallel load, webhooks, ownership, search, thesis re-check, privacy export |
| Permission matrix | Integration | same | Every route as signed-out, investor, business admin, staff |
| AI evals | `evals/` | `npm run eval` | Numbers, retrieval, refusals, injection, lender metrics. See [evals.md](../ai/evals.md) |
| End to end | `tests/e2e` | `npm run test:e2e` | Main journeys on phone and desktop, plus axe |

The end to end tests need companies with figures. `npm run db:seed -- --recorded` loads twelve from real SEC responses stored in `tests/fixtures/sec`, through the normal ingest code and without a network. It only writes to a local database. `scripts/record-sec-fixture.ts` records them again.

`tests/e2e/guides.spec.ts` needs an answer written by AI, so it runs against a second server whose AI Gateway is played by `tests/e2e/fake-gateway.mjs`. It proves the journey, not the quality of a model.

Which test covers which requirement is in [traceability.md](../requirements/traceability.md).

## Rules

1. **Tests never touch a remote database.** Integration tests use `TEST_DATABASE_URL`, a local Postgres with pgvector.
2. **No network in unit or integration tests.** SEC and AI responses are recorded fixtures.
3. **Fixture data is marked `TEST`** and is invisible outside tests.
4. **Each formula has a worked example** with a known answer, and property tests for limits and missing input.
5. **A bug fix comes with a test** that failed before the fix.
6. **Test the refusal, not only the success:** wrong user, wrong role, wrong signature, missing data.

## Tests that matter most

- 20 parallel debits against a balance of 5 never go below zero.
- The same webhook delivered twice, late, or in the wrong order has one effect.
- User B cannot read user A's upload through search, lists, chunks or citations.
- An invented number, a changed quote, a missing citation and an advice phrase are each caught.
- A thesis re-check run twice writes one check and one alert.
- A bank never gets a Beneish score.
- A statement that does not balance is flagged.
- An account export contains every user-owned table. Erasure leaves only what the retention schedule lists.

## CI

On each pull request (`.github/workflows/ci.yml`): install, validate the schema, type-check, lint, unit tests, migrate an empty Postgres, integration tests, evals on recorded responses, build. A second job runs Playwright: first on a preview build without a database (`npm run test:no-database`), then on the full site. `npm run check:public` runs first and fails on a secret, a private address or a person's details.

## What CI cannot prove

- **Live model quality.** Without an AI key, evals run on recorded responses. Real-model results are recorded separately.
- **Real Razorpay behaviour.** Needs test keys and a public webhook address.
- **India data.** No vendor is signed, so the adapter is tested on fixtures in an assumed format.
- **A preview's own database and address.** `.github/workflows/preview.yml` checks those on every Vercel preview with `tests/smoke/preview.mjs`.
