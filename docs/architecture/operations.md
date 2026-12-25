# Operations

## Hosting

The app runs on **Vercel**, in Mumbai (`bom1`), with Postgres and uploaded files on **Supabase**, also in Mumbai (`ap-south-1`). Settings are in `vercel.json`.

**A merge to `main` deploys to production.** Treat merges as releases.

## Environments

| | Local | Preview | Production |
| --- | --- | --- | --- |
| Database | Local Postgres | A Supabase project for tests | A Supabase project of its own |
| Licences shown | Not `TEST` | Set `NODE_ENV=production`, so only public, commercial and own uploads | Same |
| Payments | Razorpay test keys, or off | Test keys, or off | Off until the regulatory switch is set |
| AI | Off, or a key with a small budget | Small budget | Real budget |
| Monitoring | Off | On, separate environment name | On |

Variables are listed in [the setup guide](../setup/better-auth-and-resend.md#environment-variables).

## Database changes

1. Write the migration: `npx prisma migrate dev --name <change>` on a local database.
2. End each new table with `ALTER TABLE "name" ENABLE ROW LEVEL SECURITY;`. A test fails without it.
3. Add columns and tables first. Remove old ones in a later release.
4. CI migrates an empty Postgres and runs integration tests.
5. Rehearse anything risky on a copy of production.
6. In production, take a backup, then run `ALLOW_REMOTE_MIGRATION=true npm run db:migrate` with the session address, **before** deploying the code that needs it.

`prisma.config.ts` refuses a remote database without that flag. This protects production from a stray shell variable.

**Which address.** Supabase has three. The app uses the transaction pooler (port 6543), table changes use the session pooler (port 5432). The direct address works only over IPv6 on the free plan, so it is replaced by the session pooler, or refused.

**Public access.** Supabase puts a web API in front of the database. We do not use it, and migration `0011` closes every table to it. Switch the Data API off in the project's settings as well.

**Certificates.** `src/lib/supabase-ca.ts` holds Supabase's two public root certificates. The app and the migrations accept no others. If Supabase announces a new one, add it there first.

## First production deploy

1. Create the Vercel project from the repository and a Supabase database in Mumbai, through Vercel's Storage tab. The region cannot be changed later. Set the variables in [the setup guide](../setup/better-auth-and-resend.md#environment-variables), with different values for Preview and Production.
2. **Give Preview its own database.** A preview build changes the database it is given.
3. From your own machine, run `ALLOW_REMOTE_MIGRATION=true npm run db:migrate` against production's session address, then `npm run db:seed -- --catalogue <file>` with the real plans.
4. Deploy, and check `/api/health`.

## Jobs

*In code: `src/server/jobs`.* Each run writes a `JobRun`. Every job can be repeated safely. Staff can also start one by hand.

| Job | Runs | Does |
| --- | --- | --- |
| `refreshCoverage` | Every 4 hours | A durable workflow. Up to 40 companies a run: those someone follows first, then those already covered. Loads figures, reads new filings, then re-checks theses |
| `embedPending` | Hourly | Adds vectors to new passages. Does nothing without an AI key |
| `sweepStuckRuns` | Every 15 minutes | Fails and refunds AI runs older than 6 minutes. Closes dead jobs. Resets stuck documents |
| `monthlyGrants` | Nightly | Billing maintenance: expiries, ended plans, ledger check. Allowances themselves are issued on first use |
| `digest` | Weekly | One in-app summary per user who wants it |
| `refreshInstruments` | Weekly | Loads our company list, plus the private one if `INSTRUMENT_LIST_SOURCE` is set |
| `rankIndia` | Weekly. Does nothing without licensed prices | Ranks our own top 500 |

`extractGuidance` (every 6 hours), `refreshFx` (weekdays) and `purgeExpired` (nightly: old records, and uploads nobody finished) run too. All times are in `vercel.json`, in UTC. Vercel's free plan allows a job at most every 15 minutes and may start it up to 15 minutes late; a test keeps the file within that. Schedules run in production only, unless you switch one on for a preview.

`GET /api/cron/[job]` checks `CRON_SECRET`, which must have at least 16 characters. A request without it is refused.

## Monitoring

| Question | Where to look |
| --- | --- |
| Is the app throwing errors? | Sentry |
| Is an AI answer slow, costly or failing checks? | Langfuse, `/admin/runs` |
| Did last night's jobs run? | `/admin/jobs` |
| Is the data fresh? | `/admin/system` |
| Do the balances add up? | Billing maintenance result in `/admin/jobs` |
| What happened in one request? | Search the logs for the request id |

Alert on: error rate, checker pass rate falling, cost per answer rising, stale data, a held or failing webhook, any ledger mismatch, and a failed job.

If a signal is not connected, the screen says "Not configured".

## Routine tasks

> Role changes end that person's sessions, and an admin role has no effect until they turn on two-factor. A remote database is refused unless `ALLOW_REMOTE_USER_ADMIN=true` is set for that one command.

```bash
# Give a role. The person signs up first, then turns on two-factor.
node --env-file=.env scripts/manage-user.mjs set-role <email> business_admin

# For someone who cannot receive our confirmation email. Check that they own the address first.
node --env-file=.env scripts/manage-user.mjs confirm-email <email>

# Retire an account.
node --env-file=.env scripts/manage-user.mjs lock <email>

# Reset a password while email is off. Prints a temporary password once.
node --env-file=.env scripts/manage-user.mjs reset-password <email>
```

Confirm that the person owns the account before a reset. Share the password through a password manager or a call. Role accounts are personal, never shared.

## Switches

| To do this | Do this |
| --- | --- |
| Stop all AI | Set `AI_ENABLED=false` and redeploy |
| Cap AI spend | Lower `AI_DAILY_BUDGET_USD` or `AI_USER_DAILY_BUDGET_USD` |
| Change a model | Set `AI_MODEL_QUICK`, `AI_MODEL_DEEP` or `AI_MODEL_FALLBACK`, after an eval run |
| Stop the India vendor | Unset `INDIA_VENDOR_LICENCE_REF` |
| Stop payments | Unset the Razorpay keys |
| Undo a lens | Roll back in `/admin/lenses/[id]` |

## Incidents

1. **Look:** Sentry, `/admin/system`, `/admin/jobs`, provider status pages.
2. **Limit the harm:** use a switch above, or roll back the deploy.
3. **Tell users** if they are affected, in plain words.
4. **Fix and test.**
5. **Write it down.** If users saw a wrong number, publish it on `/corrections`.

### A wrong number was shown

Treat this as serious. Find the metric, its formula version and its statement ids. Fix the cause, recompute, find the runs and theses that used it, tell those users, and publish a correction.

### AI provider down

The runtime tries the fallback model. If that fails too, runs are refunded. Set `AI_ENABLED=false` to show facts without prose.

### Webhook problem

Events are stored before they are processed. Look for rows with no `processedAt`. Fix the cause and process the stored event again. Never add usage by hand without a ledger entry and a reason.

### Data breach

1. Stop access. Rotate `BETTER_AUTH_SECRET` and any exposed key. Lock affected accounts.
2. Save the logs.
3. Tell affected users **without delay**: what happened, what it means for them, what we did, what they can do, and whom to contact (DPDP Rule 7(1)).
4. Tell the Data Protection Board **without delay**, with details **within 72 hours** (Rule 7(2)).
5. Check whether other bodies must be told. CERT-In has its own short deadline.
6. Record what happened and when.

## Backups

Supabase's free plan makes no backups, and pauses a project after a quiet week. Before real customers, choose a plan that does, or run `pg_dump` on a schedule. Its database backups do not include uploaded files, so those need a second copy. Rehearse a restore twice a year.

## Previews

Each pull request gets a live Vercel preview. `vercel.json` builds with `scripts/vercel-build.mjs`:

- **A preview** (`VERCEL_ENV=preview`) first runs `scripts/preview-database.mjs`. It updates the **preview** database, loads the company list and recorded company data, and sets made-up prices. It refuses to run anywhere else.
- **Every other build**, production included, only builds. It never touches a database.

`GET /api/health` says whether the site can reach its database, whether the tables are current, whether it is a preview, and which commit is running.

When Vercel reports a preview as ready, `.github/workflows/preview.yml` uses it like a person would: pages, search, sign-up, a thesis and account deletion. It stops unless the site says it is a preview. If Vercel's Deployment Protection covers previews, create an automation bypass secret there and save it in the GitHub repository as `VERCEL_AUTOMATION_BYPASS_SECRET`. The workflow runs the script from the main branch, so a pull request cannot read the secret.

A preview answers at two addresses, one for its branch and one for that build, and sign-in trusts exactly those two. Production trusts only its own address.
