# Traceability

From each requirement to its code and its test. File paths were checked on 24 December 2026. Whether each test fully covers its requirement has not been confirmed row by row.

**How to read it**

- **Exists** means the file is in the repo. It does **not** mean this requirement is covered, or that the test passes. The reviewer confirms that and changes the word to **Covered**.
- **Planned** means there is no such file yet.
- A requirement is done only when it says **Covered** and CI is green.

No row says Covered yet.

## Copilot

| Requirement | Code | Code file | Test location | Test file |
| --- | --- | --- | --- | --- |
| **FR-COP-01** A signed-in user can ask a question of 3 to 2,000 characters, with up to 5 ... | `src/server/ai/service.ts` | Exists | `tests/integration/ai.test.ts` | Exists |
| **FR-COP-02** The user sees progress while the answer is prepared | `src/app/api/copilot` | Exists | `tests/integration/ai.test.ts` | Exists |
| **FR-COP-03** Every number in an answer matches a cited fact or a cited passage | `src/server/ai/validation/answer.ts` | Exists | `src/server/ai/validation/answer.test.ts`<br>`src/server/ai/agents/copilot.test.ts` | Exists<br>Exists |
| **FR-COP-04** Every citation opens its source: label, date, licence, formula version or ... | `src/server/ai/evidence/ledger.ts` | Exists | `src/server/ai/evidence/evidence.test.ts` | Exists |
| **FR-COP-05** The user picks quick or deep. Quick is the default | `src/server/ai/agents` | Exists | `src/server/ai/agents/copilot.test.ts` | Exists |
| **FR-COP-06** A question that asks for advice gets the evidence on both sides, with no ... | `src/server/ai/policy/gate.ts` | Exists | `src/server/ai/policy/gate.test.ts` | Exists |
| **FR-COP-07** Prompt attacks and topics we do not cover (F&O tips, crypto) are declined ... | `src/server/ai/policy/gate.ts` | Exists | `src/server/ai/policy/gate.test.ts` | Exists |
| **FR-COP-08** When something is unknown, the answer says so | `src/server/ai/agents` | Exists | `src/server/ai/agents/copilot.test.ts` | Exists |
| **FR-COP-09** Without an AI key, the copilot still returns facts and passages | `src/server/ai/evidence/facts-only.ts` | Exists | `src/server/ai/agents/copilot.test.ts` | Exists |
| **FR-COP-10** The same request sent twice runs once | `src/server/ai/service.ts` | Exists | `tests/integration/ai.test.ts` | Exists |
| **FR-COP-11** The user can cancel a running answer | `src/server/ai/service.ts` | Exists | `tests/integration/ai.test.ts` | Exists |
| **FR-COP-12** Conversations are listed, reopened and deleted | `src/server/ai/conversations.ts` | Exists | `tests/integration/ai.test.ts` | Exists |
| **FR-COP-13** The user can include their portfolio as context, for one question at a time | `src/server/ai/tools/workspace-tools.ts` | Exists | `src/server/ai/tools/tools.test.ts` | Exists |
| **FR-COP-14** If most of an answer is removed by the checker, it is not charged | `src/server/ai/service.ts` | Exists | `tests/integration/ai.test.ts` | Exists |
| **FR-COP-15** A lens can shape an answer | `src/server/ai/lens-context.ts` | Exists | `tests/integration/ai.test.ts` | Exists |

## Company page

| Requirement | Code | Code file | Test location | Test file |
| --- | --- | --- | --- | --- |
| **FR-COM-01** Anyone can find a company by name or symbol | `src/server/market/instruments.ts` | Exists | `tests/integration/market.test.ts` | Exists |
| **FR-COM-02** The page shows an overview, financials, valuation, forensic checks, filings, ... | `src/server/market/company.ts` | Exists | `tests/integration/market.test.ts` | Exists |
| **FR-COM-03** Every number shows its source and date | `src/server/market/company.ts` | Exists | `tests/integration/market.test.ts` | Exists |
| **FR-COM-04** A missing value shows "Not available" and the reason | `src/server/market/metrics.ts` | Exists | `src/server/finance/metrics.test.ts`<br>`tests/integration/market.test.ts` | Exists<br>Exists |
| **FR-COM-05** Prices are labelled end of day or delayed | `src/server/market/company.ts` | Exists | `tests/integration/market.test.ts` | Exists |
| **FR-COM-06** Company pages can be read without an account and indexed by search engines | `src/app/(companies)` | Exists | `tests/e2e/public.spec.ts` | Exists |
| **FR-COM-07** Banks and NBFCs show lender metrics in place of ones that do not apply | `src/server/finance/compute.ts` | Exists | `src/server/finance/metrics.test.ts` | Exists |

## Thesis tracker

| Requirement | Code | Code file | Test location | Test file |
| --- | --- | --- | --- | --- |
| **FR-THS-01** A user can save a thesis with 1 to 8 reasons (claims) | `src/server/thesis` | Exists | `tests/integration/thesis.test.ts` | Exists |
| **FR-THS-02** The copilot can draft a thesis. The user must confirm it before it is saved | `src/server/thesis` | Exists | `tests/integration/thesis.test.ts` | Exists |
| **FR-THS-03** Metric claims are checked by code when a new filing or statement lands | `src/server/thesis` | Exists | `tests/integration/thesis.test.ts` | Exists |
| **FR-THS-04** Text claims are checked by an AI read of the new filing | `src/server/thesis` | Exists | `tests/integration/thesis.test.ts` | Exists |
| **FR-THS-05** Each check result is `HOLDS`, `WEAKENING`, `BROKEN` or `NO_DATA`, with an ... | `src/server/thesis` | Exists | `tests/integration/thesis.test.ts` | Exists |
| **FR-THS-06** The same filing never checks the same claim twice | `src/server/thesis` | Exists | `tests/integration/thesis.test.ts` | Exists |
| **FR-THS-07** The user is told when a thesis changes state | `src/server/thesis` | Exists | `tests/integration/thesis.test.ts` | Exists |
| **FR-THS-08** The number of tracked theses follows the plan | `src/server/thesis` | Exists | `tests/integration/thesis.test.ts` | Exists |
| **FR-THS-09** A thesis can be edited, archived and deleted | `src/server/thesis` | Exists | `tests/integration/thesis.test.ts` | Exists |

## Red flags

| Requirement | Code | Code file | Test location | Test file |
| --- | --- | --- | --- | --- |
| **FR-FLG-01** Beneish, Piotroski, Altman, cash conversion and accruals are computed for ... | `src/server/finance/metrics/forensic.ts` | Exists | `src/server/finance/core/published.test.ts`<br>`src/server/finance/core/analytics.test.ts` | Exists<br>Exists |
| **FR-FLG-02** Each flag has a severity, a plain explanation, the metrics behind it and the ... | `src/server/finance/red-flags.ts` | Exists | `src/server/finance/red-flags.test.ts` | Exists |
| **FR-FLG-03** Promoter pledge and auditor changes are flagged where data exists | `src/server/finance/red-flags.ts` | Exists | `src/server/finance/red-flags.test.ts` | Exists |
| **FR-FLG-04** A flag is a prompt to look closer, not an accusation | `src/server/finance/red-flags.ts` | Exists | `src/server/finance/red-flags.test.ts` | Exists |

## Promise tracker

| Requirement | Code | Code file | Test location | Test file |
| --- | --- | --- | --- | --- |
| **FR-PRM-01** Management guidance is extracted from filings and transcripts with the exact ... | `src/server/ai` | Exists | `tests/integration/guidance.test.ts` | Exists |
| **FR-PRM-02** Each promise is later marked met, missed, dropped or cannot be verified | `src/server/ai` | Exists | `tests/integration/guidance.test.ts` | Exists |
| **FR-PRM-03** The user can open the original passage for each promise | `src/server/ai` | Exists | `tests/integration/guidance.test.ts` | Exists |

## What changed

| Requirement | Code | Code file | Test location | Test file |
| --- | --- | --- | --- | --- |
| **FR-DIF-01** The user can compare two filings of the same type | `src/server/ai/diff` | Exists | `src/server/ai/diff/filing-diff.test.ts` | Exists |
| **FR-DIF-02** Differences in numbers come from stored statements, not from the model | `src/server/ai/diff` | Exists | `src/server/ai/diff/filing-diff.test.ts` | Exists |

## Screener

| Requirement | Code | Code file | Test location | Test file |
| --- | --- | --- | --- | --- |
| **FR-SCR-01** The user can type a plain-English screen and see it turned into editable ... | `src/server/ai/screen` | Exists | `src/server/ai/screen/rules.test.ts` | Exists |
| **FR-SCR-02** Filters use only the closed metric list | `src/server/screener/index.ts` | Exists | `tests/integration/screener.test.ts` | Exists |
| **FR-SCR-03** Results can be sorted and paged | `src/server/screener/index.ts` | Exists | `tests/integration/screener.test.ts` | Exists |
| **FR-SCR-04** Companies with missing values are not treated as passing or as zero | `src/server/screener/index.ts` | Exists | `tests/integration/screener.test.ts` | Exists |
| **FR-SCR-05** Screens can be saved | `src/server/screener/index.ts` | Exists | `tests/integration/screener.test.ts` | Exists |

## Compare

| Requirement | Code | Code file | Test location | Test file |
| --- | --- | --- | --- | --- |
| **FR-CMP-01** Up to 5 companies can be compared on the same metrics | `src/server/market` | Exists | `tests/integration/market.test.ts` | Exists |
| **FR-CMP-02** Unlike companies are flagged | `src/server/market` | Exists | `tests/integration/market.test.ts` | Exists |

## Portfolio

| Requirement | Code | Code file | Test location | Test file |
| --- | --- | --- | --- | --- |
| **FR-PTF-01** The user can import a CSV and review it before saving | `src/server/portfolio` | Exists | `tests/integration/portfolio.test.ts` | Exists |
| **FR-PTF-02** An ambiguous symbol is never guessed | `src/server/market/instruments.ts` | Exists | `tests/integration/portfolio.test.ts` | Exists |
| **FR-PTF-03** Totals across currencies use a dated exchange rate | `src/server/portfolio` | Exists | `tests/integration/portfolio.test.ts` | Exists |
| **FR-PTF-04** The page shows weights, concentration and which holdings have no thesis | `src/server/portfolio` | Exists | `tests/integration/portfolio.test.ts` | Exists |
| **FR-PTF-05** Holdings can be edited and deleted | `src/server/portfolio` | Exists | `tests/integration/portfolio.test.ts` | Exists |

## Watchlists

| Requirement | Code | Code file | Test location | Test file |
| --- | --- | --- | --- | --- |
| **FR-WLS-01** The user can create, rename and delete watchlists, and add or remove companies | `src/server/portfolio/watchlists.ts` | Exists | `tests/integration/portfolio.test.ts` | Exists |

## Inbox

| Requirement | Code | Code file | Test location | Test file |
| --- | --- | --- | --- | --- |
| **FR-INB-01** The user sees thesis changes, new filings, resolved promises, results due, ... | `src/server/notifications` | Exists | `tests/integration/notifications.test.ts` | Exists |
| **FR-INB-02** The same event is never sent twice | `src/server/notifications` | Exists | `tests/integration/notifications.test.ts` | Exists |
| **FR-INB-03** Alerts can be marked read. The digest can be turned off | `src/server/notifications` | Exists | `tests/integration/notifications.test.ts` | Exists |
| **FR-INB-05** What changed since the user last looked | `src/server/whats-new`, `src/app/(app)/portfolio/whats-new` | Exists | `src/server/whats-new/news.test.ts`, `tests/integration/whats-new.test.ts`, `tests/e2e/whats-new.spec.ts` | Exists |
| **FR-INB-04** The digest can be sent by email | `src/server/notifications` | Exists | `tests/integration/notifications.test.ts` | Exists |

## My documents

| Requirement | Code | Code file | Test location | Test file |
| --- | --- | --- | --- | --- |
| **FR-DOC-01** The user can upload a PDF and link it to a company | `src/server/filings/uploads.ts` | Exists | `tests/integration/filings.test.ts` | Exists |
| **FR-DOC-02** An upload is visible only to its owner | `src/server/filings/list.ts` | Exists | `tests/integration/filings.test.ts` | Exists |
| **FR-DOC-03** Uploading an identical file again does not duplicate it | `src/server/filings/uploads.ts` | Exists | `tests/integration/filings.test.ts` | Exists |
| **FR-DOC-04** The user can delete an upload | `src/server/filings/uploads.ts` | Exists | `tests/integration/filings.test.ts` | Exists |
| **FR-DOC-05** The user can paste the link of a PDF | `src/server/filings/link` | Exists | `src/server/filings/link/open.test.ts`, `tests/integration/documents.test.ts` | Exists |
| **FR-DOC-06** A question can go to one or several documents | `src/server/ai/agents/documents.ts` | Exists | `evals/cases/document.json`, `tests/e2e/documents.spec.ts` | Exists |
| **FR-DOC-07** What was said is set against what was reported | `src/server/filings/said` | Exists | `src/server/filings/said/said.test.ts`, `tests/integration/documents.test.ts` | Exists |
| **FR-DOC-08** What to look at twice in an annual report | `src/server/filings/warnings` | Exists | `src/server/filings/warnings/warnings.test.ts`, `tests/integration/documents.test.ts` | Exists |
| **FR-DOC-05** Text inside a document is treated as data, not instructions | `src/server/ai/evidence/untrusted.ts` | Exists | `src/server/ai/evidence/evidence.test.ts`<br>`evals/` | Exists<br>Exists |

## Sign-in and accounts

| Requirement | Code | Code file | Test location | Test file |
| --- | --- | --- | --- | --- |
| **FR-AUT-01** A user can sign up and sign in with email and password, or with Google when ... | `src/server/auth` | Exists | `tests/integration/auth.test.ts` | Exists |
| **FR-AUT-02** Passwords are stored only as scrypt hashes | `src/server/auth/auth.ts` | Exists | `tests/integration/auth.test.ts` | Exists |
| **FR-AUT-03** Business admins and staff must use two-factor sign-in | `src/server/auth/rules.ts` | Exists | `src/server/auth/rules.test.ts`<br>`tests/integration/auth.test.ts` | Exists<br>Exists |
| **FR-AUT-04** Sessions can be revoked | `src/server/auth` | Exists | `tests/integration/auth.test.ts` | Exists |
| **FR-AUT-05** Sign-in attempts are rate limited across servers | `src/server/auth` | Exists | `tests/integration/auth.test.ts` | Exists |
| **FR-AUT-06** Password reset never reveals whether an account exists | `src/server/auth` | Exists | `tests/integration/auth.test.ts` | Exists |
| **FR-AUT-07** Role changes happen only through an admin action or the operator script | `src/server/auth` | Exists | `tests/integration/auth.test.ts` | Exists |

## Onboarding

| Requirement | Code | Code file | Test location | Test file |
| --- | --- | --- | --- | --- |
| **FR-ONB-01** Onboarding asks for as little as possible: market and consent, then a ... | `src/server/auth/account.ts` | Exists | `tests/integration/auth.test.ts` | Exists |
| **FR-ONB-02** Consent is asked per purpose and stored with the notice version | `src/server/auth/account.ts` | Exists | `tests/integration/auth.test.ts` | Exists |
| **FR-ONB-03** Onboarding ends on a useful screen | `src/server/auth/account.ts` | Exists | `tests/integration/auth.test.ts` | Exists |

## Plans and billing

| Requirement | Code | Code file | Test location | Test file |
| --- | --- | --- | --- | --- |
| **FR-BIL-01** The user sees what is left this month, and when it resets | `src/server/billing` | Exists | `tests/integration/billing.test.ts` | Exists |
| **FR-BIL-02** Access is granted only by a verified Razorpay webhook | `src/server/billing` | Exists | `tests/integration/billing.test.ts` | Exists |
| **FR-BIL-03** A duplicate or late webhook has no second effect | `src/server/billing` | Exists | `tests/integration/billing.test.ts` | Exists |
| **FR-BIL-04** Usage never goes below zero, even with parallel requests | `src/server/billing` | Exists | `tests/integration/billing.test.ts` | Exists |
| **FR-BIL-05** Allowances are spent in a fixed order | `src/server/billing` | Exists | `tests/integration/billing.test.ts` | Exists |
| **FR-BIL-06** Failed and mostly removed answers are refunded automatically | `src/server/billing` | Exists | `tests/integration/billing.test.ts` | Exists |
| **FR-BIL-07** The user can cancel. Access lasts to the end of the paid period | `src/server/billing` | Exists | `tests/integration/billing.test.ts` | Exists |
| **FR-BIL-08** Plans cannot be sold in production until the regulatory switch allows it | `src/server/billing` | Exists | `tests/integration/billing.test.ts` | Exists |
| **FR-BIL-09** No plan or advance payment runs longer than one year | `src/server/billing` | Exists | `tests/integration/billing.test.ts` | Exists |
| **FR-BIL-10** Live payments | `src/server/billing` | Exists | `tests/integration/billing.test.ts` | Exists |

## Privacy centre

| Requirement | Code | Code file | Test location | Test file |
| --- | --- | --- | --- | --- |
| **FR-PRV-01** The user sees what is stored, why, for how long and who processes it | `src/server/privacy` | Exists | `tests/integration/privacy.test.ts` | Exists |
| **FR-PRV-02** The user can download their data | `src/server/privacy` | Exists | `tests/integration/privacy.test.ts` | Exists |
| **FR-PRV-03** The user can delete their account | `src/server/privacy` | Exists | `tests/integration/privacy.test.ts` | Exists |
| **FR-PRV-04** The user can give and withdraw consent | `src/server/privacy` | Exists | `tests/integration/privacy.test.ts` | Exists |
| **FR-PRV-05** The user can ask for a correction or raise a grievance | `src/server/privacy` | Exists | `tests/integration/privacy.test.ts` | Exists |
| **FR-PRV-06** The user can name a nominee | `src/server/privacy` | Exists | `tests/integration/privacy.test.ts` | Exists |
| **FR-PRV-07** The user can delete a single conversation, thesis, upload or portfolio | `src/server/privacy` | Exists | `tests/integration/privacy.test.ts` | Exists |

## Admin and operations

| Requirement | Code | Code file | Test location | Test file |
| --- | --- | --- | --- | --- |
| **FR-ADM-01** A business admin can draft, test, activate and roll back a lens | `src/server/admin` | Exists | `tests/integration/admin.test.ts` | Exists |
| **FR-ADM-02** A lens with a real investor's name, a verdict or position sizing is rejected | `src/server/admin` | Exists | `tests/integration/admin.test.ts` | Exists |
| **FR-ADM-03** A business admin can grant usage with a reason | `src/server/admin` | Exists | `tests/integration/admin.test.ts` | Exists |
| **FR-ADM-04** A business admin can manage plans, prices and corrections | `src/server/admin` | Exists | `tests/integration/admin.test.ts` | Exists |
| **FR-ADM-05** Staff can see job health, AI runs and data freshness | `src/server/admin/health.ts` | Exists | `tests/integration/admin.test.ts` | Exists |
| **FR-ADM-06** Staff viewing AI runs do not see a user's questions or holdings by default | `src/server/admin/runs.ts` | Exists | `src/server/admin/pure.test.ts` | Exists |
| **FR-ADM-07** A business admin can write, run and judge test questions about real companies | `src/server/test-questions` | Exists | `tests/integration/test-questions.test.ts` | Exists |
| **FR-ADM-08** Staff can read the test results and open their AI runs | `src/app/admin/test-results` | Exists | `tests/e2e/guides.spec.ts` | Exists |
| **FR-ADM-09** A business admin can start a guide or a test question from a sample | `src/server/samples` | Exists | `tests/integration/samples.test.ts` | Exists |

## Trust and public pages

| Requirement | Code | Code file | Test location | Test file |
| --- | --- | --- | --- | --- |
| **FR-TRU-01** The methodology page explains every metric, formula and version | `src/app/(public)/methodology` | Exists | `tests/e2e/public.spec.ts` | Exists |
| **FR-TRU-02** Mistakes are published | `src/app/(public)` | Exists | `tests/e2e/public.spec.ts` | Exists |
| **FR-TRU-03** Legal pages exist: terms, privacy, disclaimer, data sources, grievance | `src/app/(public)` | Exists | `tests/e2e/public.spec.ts` | Exists |
| **FR-TRU-04** Every AI answer carries the AI disclosure | `src/server/policy.ts` | Exists | `tests/integration/ai.test.ts` | Exists |

## Regulatory switch

| Requirement | Code | Code file | Test location | Test file |
| --- | --- | --- | --- | --- |
| **FR-REG-01** Without a registration number, the product runs in research-tool mode | `src/server/policy.ts` | Exists | `src/server/policy.test.ts` | Exists |
| **FR-REG-02** Recommendations are never possible, in any mode | `src/server/policy.ts` | Exists | `src/server/policy.test.ts` | Exists |
| **FR-REG-03** Unlicensed and test data cannot be served in production | `src/server/policy.ts` | Exists | `src/server/policy.test.ts` | Exists |
| **FR-REG-04** Model portfolios and paid deep memos after registration | `src/server/policy.ts` | Exists | `src/server/policy.test.ts` | Exists |

## Non-functional requirements

| Requirement | Where it is enforced | Where it is checked |
| --- | --- | --- |
| NFR-PERF | Limits in `src/server/ai/config.ts`, indexes in `prisma/migrations` | Sentry and `AiRun`, once live. No measurements yet |
| NFR-REL | `src/server/lib/errors.ts`, `src/server/jobs/jobs.ts`, `src/server/billing/maintenance.ts` | `tests/integration/billing.test.ts` for the ledger. Restore drill not done |
| NFR-COST | `src/server/ai/config.ts`, `src/server/ai/budget.ts` | `src/server/ai/agents/copilot.test.ts`. Real costs need an AI key |
| NFR-AI | `src/server/ai/validation`, `src/server/ai/policy` | Unit tests now, `evals/` planned. No live-model result yet |
| NFR-DATA | `src/server/policy.ts`, `src/server/market/providers/router.ts`, `src/server/finance` | `src/server/finance/**/*.test.ts`, `tests/integration/market.test.ts` planned |
| NFR-SEC | `src/server/lib/route.ts`, `src/server/auth` | `tests/integration/auth.test.ts`. Full permission matrix planned |
| NFR-PRV | `src/server/privacy` | `tests/integration/privacy.test.ts` |
| NFR-A11Y, NFR-UX | `src/components`, `src/app/globals.css` | Playwright and axe, planned. Manual pass planned |
