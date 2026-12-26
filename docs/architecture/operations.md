# Operations

## Hosting

The app runs on **Vercel**, in Singapore (`sin1`), with Postgres and uploaded files on **Neon**, also in Singapore. Settings are in `vercel.json`. Both [move to Mumbai](#move-to-supabase) before real customers join.

**A merge to `main` deploys to production.** Treat merges as releases.

## Environments

| | Local | Preview | Production |
| --- | --- | --- | --- |
| Database and files | Local Postgres, `.data` | A Neon project for tests | A project of its own |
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
6. In production, take a backup, then run `ALLOW_REMOTE_MIGRATION=true npm run db:migrate` with the address for table changes, **before** deploying the code that needs it.

`prisma.config.ts` refuses a remote database without that flag. This protects production from a stray shell variable.

**Which address.** The app uses a pooled address, table changes never do.

- **Neon:** the pooled address has `-pooler` in its name. Table changes use the same address without it, even if only the pooled one is set.
- **Supabase:** the app uses the transaction pooler (port 6543), table changes the session pooler (port 5432). The direct address works only over IPv6 on the free plan, so it is replaced by the session pooler, or refused.

**Public access.** Supabase puts a web API in front of the database. We do not use it, and migration `0011` closes every table to it. On Neon, leave the Data API off.

**Certificates** are always checked. Neon's come from a public authority. For Supabase the app accepts only its two root certificates, in `src/lib/supabase-ca.ts`. If Supabase announces a new one, add it there first.

## First production deploy

1. Create the Vercel project from the repository and a Neon database in Singapore, through Vercel's Storage tab, with Neon's Auth and Realtime off. The region cannot be changed later. Set up [file storage](../setup/better-auth-and-resend.md#file-storage) and the variables in [the setup guide](../setup/better-auth-and-resend.md#environment-variables), with different values for Preview and Production.
2. **Give Preview its own database.** A preview build changes the database it is given.
3. From your own machine, run `ALLOW_REMOTE_MIGRATION=true npm run db:migrate` against production's address for table changes, then `npm run db:seed -- --catalogue <file>` with the real plans.
4. Deploy, and check `/api/health`.

## Bank figures on a database in use

The ratios of the private banks come with the code (`figures.json`), and no job loads them. After a deploy that changes that file, and once for a database that was filled before it existed, run this from your own machine with production's `DATABASE_URL`:

```bash
npm run db:bank-reports
```

It adds the private banks that are not in the company list yet, marks them, prints which banks were loaded, and works out their measures again. It touches no plan, price or user, asks no other site, and can be repeated. The site keeps a company's figures for ten minutes and refreshes them behind the first visit after that, so open one bank page once after loading. New installations and preview builds get the figures from the seed.

## Jobs

*In code: `src/server/jobs`.* Each run writes a `JobRun`. Every job can be repeated safely. Staff can also start one by hand.

| Job | Runs | Does |
| --- | --- | --- |
| `refreshCoverage` | Every 4 hours | A durable workflow. Up to 40 companies a run: those someone follows first, then those already covered. Loads figures, reads new filings, then re-checks theses |
| `embedPending` | Hourly | Adds vectors to new passages. Does nothing without an AI key |
| `sweepStuckRuns` | Every 15 minutes | Fails and refunds AI runs older than 6 minutes. Closes dead jobs. Resets stuck documents |
| `monthlyGrants` | Nightly | Billing maintenance: expiries, ended plans, ledger check. Allowances themselves are issued on first use |
| `digest` | Weekly | One in-app note that something is new, for each user who switched it on. It leads to `/portfolio/whats-new`, which works without this job |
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

Neon's free plan can take the database back at most 6 hours, and cannot bring back a deleted file. Supabase's free plan makes no backups and pauses a project after a quiet week. Before real customers, choose a plan that makes them, or run `pg_dump` on a schedule. Database backups do not include uploaded files, so those need a second copy. Rehearse a restore twice a year.

## Neon's free plan

| Limit | What happens at the limit |
| --- | --- |
| 1 GB of database | Saving fails |
| 5 GB of files | Neon does not say. Expect uploads to fail |
| 5 GB sent out a month, by the database and the files together | **The database stops until the next month**, and the site with it |
| About 400 hours awake a month, at the smallest size | Neon does not say. Expect the database to stop until the next month |
| Sleeps after 5 idle minutes | The next visitor waits while it wakes, usually under a second. The app waits up to 15 seconds |

What uses up the 5 GB, measured on test data in December 2026:

- **A company's figures: about 0.7 MB,** kept for 10 minutes for everyone (`src/server/market/kept.ts`). The company page, comparisons, boards, reasons and AI answers share that copy, so opening them again costs a few KB.
- **An answer:** a few KB, plus the company's figures when they are not kept yet.
- **The front page: about 1 MB,** at most once an hour.
- **A report: its own size once,** when it is checked after the upload, and about 8 MB more: only the pieces a page needs are fetched, 2 to 8 MB to read the figures and 1 to 4 MB each time it is opened beside them. Measured on five reports of 8 to 47 MB. Uploading itself does not count, and boards never open a file. One person can have about 200 MB of files read in an hour, so three reports of 50 MB, or ten of 10 MB. The download of their own data has a separate limit.

So 5 GB is roughly 7,000 loads of company figures, or 85 reports of 50 MB, or 270 of 10 MB. Jobs in production also count, and one runs every 15 minutes, which keeps the database awake for a third of the day. Watch the usage page in Neon.

## Move to Supabase

Do this **before real customers join**. It needs no new code. You need the Vercel command line, linked to the project, `psql`, `pg_dump` and `pg_restore` at least as new as Neon's Postgres (18 today; a newer tool may read an older server, not the reverse), and [rclone](https://rclone.org).

**1. Prepare Supabase.** Create a project in **Mumbai** (`ap-south-1`) and switch its **Data API off**. In Storage, create a **private** bucket `reports` that takes only `application/pdf`, up to 50 MB. In Storage → S3, switch the S3 connection on and create an access key.

**2. Put both addresses in one terminal,** in this repository. For Neon the address without `-pooler`, for Supabase the **Session pooler** (port 5432), each ending in `?sslmode=verify-full`. The extra settings check each server's certificate.

```bash
node -e "import('./src/lib/supabase-ca.ts').then((m) => process.stdout.write(m.SUPABASE_CA.join('')))" > /tmp/supabase.crt
export NEON='<address>&sslrootcert=system'
export SUPABASE='<address>&sslrootcert=/tmp/supabase.crt'
```

**3. Stop all writing.** Nothing may be saved from here until step 8.

Switch every schedule off, wait until no job is running, then close the site. Visitors see Vercel's error page. The last command makes Neon refuse any change, so a job or an old deployment that is still alive fails instead of saving something that is left behind.

```bash
for name in $(node -p "Object.keys(require('./vercel.json').schedules).join(' ')"); do vercel schedules disable $name; done
RUNNING="SELECT (SELECT count(*) FROM job_runs WHERE status = 'RUNNING') + (SELECT count(*) FROM ai_runs WHERE status IN ('QUEUED', 'RUNNING', 'VALIDATING')) + (SELECT count(*) FROM report_reads WHERE status = 'READING')"
psql "$NEON" -Atc "$RUNNING"                # repeat until it prints 0
vercel project pause
sleep 300; psql "$NEON" -Atc "$RUNNING"     # five minutes is the longest a request can run. Still 0
psql "$NEON" -c 'ALTER DATABASE neondb SET default_transaction_read_only = on' -c 'SELECT count(pg_terminate_backend(pid)) FROM pg_stat_activity WHERE datname = current_database() AND usename = current_user AND pid <> pg_backend_pid()'
```

A job whose server died stays `RUNNING`: look in `/admin/jobs` before the site is closed, and let `sweepStuckRuns` close it.

**4. Copy the database.** The second command closes the new database to the public web roles before any data arrives. It prints many "no privileges could be revoked" warnings, which are normal.

```bash
psql "$SUPABASE" -c 'CREATE EXTENSION IF NOT EXISTS vector SCHEMA public' -c 'CREATE EXTENSION IF NOT EXISTS pg_trgm SCHEMA public'
psql "$SUPABASE" -v ON_ERROR_STOP=1 -q -f prisma/migrations/0011_close_public_access/migration.sql
pg_dump "$NEON" --format=custom --schema=public --no-owner --no-privileges --file=/tmp/copy.dump
pg_restore --dbname="$SUPABASE" --schema=public --no-owner --no-privileges --single-transaction /tmp/copy.dump
```

**5. Check it.** The first command must print nothing: `<` marks a count on Neon, `>` one on Supabase. The second must print 0. The third must say the schema is up to date.

```bash
COUNT="SELECT relname, (xpath('//n/text()', query_to_xml(format('SELECT count(*) AS n FROM public.%I', relname), false, true, '')))[1] AS n FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' ORDER BY relname COLLATE \"C\""
diff <(psql "$NEON" -Atc "$COUNT") <(psql "$SUPABASE" -Atc "$COUNT")
psql "$SUPABASE" -Atc "SELECT count(*) FROM pg_class c, unnest(ARRAY['anon', 'authenticated', 'service_role']) AS r WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND (NOT c.relrowsecurity OR has_table_privilege(r, c.oid, 'SELECT, INSERT, UPDATE, DELETE'))"
DATABASE_URL_UNPOOLED="$SUPABASE" ALLOW_REMOTE_MIGRATION=true npx prisma migrate status
```

**6. Copy the files.** Run `rclone config` twice to add `neon` and `supabase`, both of type S3, with the values of the `STORAGE_` settings. Then:

```bash
rclone copy neon:reports supabase:reports
rclone check neon:reports supabase:reports
```

**7. Switch.** In Vercel, disconnect the Neon database, so that none of its addresses stay behind. Set `DATABASE_URL` (transaction pooler, port 6543), `DATABASE_URL_UNPOOLED` (session pooler, port 5432) and the five [`STORAGE_` settings](../setup/better-auth-and-resend.md#file-storage). Keep `BETTER_AUTH_SECRET`, so people stay signed in. In the repository, change the region in `vercel.json` to `bom1` (a test names it too), Neon to Supabase in Mumbai on the privacy page and in `src/server/privacy/overview.ts`, and `NOTICE_VERSION`. Run the first check in step 5 once more: still nothing. Then deploy. While a project is paused Vercel does not put a new deployment live by itself: promote it.

**8. Open and check at once.** `vercel project resume`. `/api/health` says `ok` and names the new commit. If it names the old one, promote the new deployment. Sign in with an account from before the move, open an old board, download an old report, upload a new one and delete it. From now on `>` lines in the first check are normal, because the new site is in use. A new `<` line would mean that something still writes to Neon. Then switch the schedules on again: the loop of step 3 with `enable`.

**9. Delete the old copy the same day:** the Neon project with its files, and `/tmp/copy.dump`. It holds everyone's data, and nobody's later request to delete theirs reaches it.

### Going back

**Before step 8,** nothing has been saved or deleted on Supabase. Let Neon save again (`psql "$NEON" -c 'SET default_transaction_read_only = off' -c 'ALTER DATABASE neondb RESET default_transaction_read_only'`), put the old settings back, undo the change in the repository (region, privacy page, `src/server/privacy/overview.ts`), give `NOTICE_VERSION` a new value, deploy, promote, resume, and switch the schedules on.

**After step 8, never point the site at the old copy again.** It still holds every account, file and chat that someone has deleted since, and would bring them back. Move again in the other direction instead, with all the steps above, into an **empty** Neon project and bucket. What was deleted stays deleted, and nothing saved since is lost. This command names what the old copy would bring back:

```bash
GONE="SELECT 'account ' || id FROM better_auth_users UNION ALL SELECT 'document ' || id FROM filings WHERE owner_user_id IS NOT NULL ORDER BY 1"
comm -23 <(psql "$NEON" -Atc "$GONE" | LC_ALL=C sort) <(psql "$SUPABASE" -Atc "$GONE" | LC_ALL=C sort)
```

## Previews

Each pull request gets a live Vercel preview. `vercel.json` builds with `scripts/vercel-build.mjs`:

- **A preview** (`VERCEL_ENV=preview`) first runs `scripts/preview-database.mjs`. It updates the **preview** database, loads the company list and recorded company data, and sets made-up prices. It refuses to run anywhere else.
- **A preview with no database address at all** skips that step, says so in the build log and builds. Its public pages work. Pages that need data, and sign-in, answer 503 with "This test site isn't connected to its database yet". An address that is set but does not work still stops the build. Connect a database and deploy again to get the full site.
- **Every other build**, production included, only builds. It never touches a database, and stops when no address is set.

`GET /api/health` says whether the site has a database (`not_set` if not) and can reach it, whether the tables are current, whether it is a preview, and which commit is running.

When Vercel reports a preview as ready, `.github/workflows/preview.yml` uses it like a person would: pages, search, sign-up, a thesis and account deletion. It stops unless the site says it is a preview. If Vercel's Deployment Protection covers previews, create an automation bypass secret there and save it in the GitHub repository as `VERCEL_AUTOMATION_BYPASS_SECRET`. On a preview without a database it checks the public pages only, and passes with a warning that says what was not tested. The workflow runs the script from the main branch, so a pull request cannot read the secret.

A preview answers at two addresses, one for its branch and one for that build, and sign-in trusts exactly those two. Production trusts only its own address.
