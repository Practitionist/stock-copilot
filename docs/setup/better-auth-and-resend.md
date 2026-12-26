# Setup guide

For engineers setting up a local, preview or production environment. It covers the database, sign-in, email and every environment variable.

Secrets live in the password manager and the hosting environment, never in the repo.

## Quick start

You need Node.js 22.18 or later, and Postgres 16 with the `pgvector` extension.

```bash
# A local Postgres with pgvector
docker run --name copilot-db -e POSTGRES_USER=copilot -e POSTGRES_PASSWORD=copilot -e POSTGRES_DB=copilot -p 5432:5432 -d pgvector/pgvector:pg16

cp .env.example .env
# Set DATABASE_URL="postgresql://copilot:copilot@localhost:5432/copilot"
# Set BETTER_AUTH_SECRET with: openssl rand -base64 32

npm install
npm run db:migrate
npm run db:seed
npm run dev
```

Nothing else is needed to start. Without an AI key the copilot returns facts and passages. Without payment keys, checkout says it is not switched on.

**Check `DATABASE_URL` before each database command.** Your shell may already hold one that points at a remote database. `prisma.config.ts` refuses remote hosts unless `ALLOW_REMOTE_MIGRATION=true` is set.

## Environment variables

All of them are read and validated in `src/server/env.ts`. Blank means unset. Secrets have no fallback. A Vercel preview may leave out the database and `BETTER_AUTH_SECRET` together: it then opens [without a database](../architecture/operations.md#previews).

### Required

| Variable | Notes |
| --- | --- |
| `DATABASE_URL` | The app's database. On Vercel the Neon integration sets it. The Supabase one sets `POSTGRES_PRISMA_URL` and `POSTGRES_URL` instead, which are read when this is unset |
| `DATABASE_URL_UNPOOLED` | For migrations, when it differs. The Neon integration sets it. With Supabase, `POSTGRES_URL_NON_POOLING` is read instead |
| `BETTER_AUTH_SECRET` | At least 32 characters. Different per environment. Changing it signs everyone out |
| `NEXT_PUBLIC_APP_URL` | The site's own address. Locally it defaults to `http://localhost:3000`. On Vercel it can stay unset: production uses the project's production address, and a preview always uses its own |

### AI

| Variable | Default | Notes |
| --- | --- | --- |
| `AI_GATEWAY_API_KEY` | none | Or `VERCEL_OIDC_TOKEN`, which Vercel provides |
| `AI_ENABLED` | `true` | The kill switch |
| `AI_MODEL_QUICK` | `anthropic/claude-haiku-5.5` | Quick answers |
| `AI_MODEL_DEEP` | `anthropic/claude-sonnet-5.6` | Memos |
| `AI_MODEL_FALLBACK` | `google/gemini-3.8-flash` | Used when the first model fails |
| `AI_MODEL_EMBEDDING` | `openai/text-embedding-3-small` | 1,536 numbers per passage. Changing it means re-indexing |
| `AI_DAILY_BUDGET_USD` | `10` | Whole site |
| `AI_USER_DAILY_BUDGET_USD` | `1` | Per user |

Change a model only after running the evals.

### Sign-in and email

| Variable | Notes |
| --- | --- |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google sign-in appears only when both are set |
| `AUTH_EMAIL_ENABLED`, `RESEND_API_KEY`, `RESEND_FROM_EMAIL` | Email works only when all three are set. See [Email disabled mode](#email-disabled-mode) |

### Payments

| Variable | Notes |
| --- | --- |
| `RAZORPAY_KEY_ID`, `RAZORPAY_SECRET` | Test keys start with `rzp_test_`. A live key is refused unless the app is in production **and** `SEBI_RA_REGISTRATION` is set |
| `RAZORPAY_WEBHOOK_SECRET` | Checks that events are real |

### Data and jobs

| Variable | Notes |
| --- | --- |
| `SEC_USER_AGENT` | Names our client to the SEC. The SEC asks for a company name and a contact address. Use a shared mailbox, never a person's |
| `INSTRUMENT_LIST_SOURCE` | Optional. A private company list, as a file path or an https address. See [market-data.md](../architecture/market-data.md#the-company-list) |
| `PLAN_CATALOGUE_PATH` | Optional, for `npm run db:seed` only. A file with the real plans and prices, kept outside the repository |
| `INDIA_VENDOR_BASE_URL`, `INDIA_VENDOR_API_KEY`, `INDIA_VENDOR_LICENCE_REF` | All three, or the vendor stays off. The last is the reference of the signed contract |
| `STORAGE_ENDPOINT`, `STORAGE_REGION`, `STORAGE_BUCKET`, `STORAGE_ACCESS_KEY_ID`, `STORAGE_SECRET_ACCESS_KEY` | Uploaded files, in a private bucket of any store that speaks S3. All five, or only `STORAGE_BUCKET` with Vercel's Neon integration, or none: with only some, the build on Vercel stops and names the missing ones. Set by hand: see [File storage](#file-storage). Locally leave them unset: files stay in `.data`. The secret key opens every file, so it never goes to a browser |
| `CRON_SECRET` | At least 16 characters. Vercel sends it with each scheduled call |

### Monitoring and regulation

| Variable | Notes |
| --- | --- |
| `SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_DSN` | Off when unset. The second is for errors in the browser |
| `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`, `LANGFUSE_BASE_URL` | Off when unset |
| `SEBI_RA_REGISTRATION` | **Leave unset** until registration is granted. See [ADR-0004](../adr/ADR-0004-regulatory-switch.md) |

### Tests and tools

`TEST_DATABASE_URL` for integration tests, `SHADOW_DATABASE_URL` if Prisma needs one, and `ALLOW_REMOTE_MIGRATION` for one deliberate production migration. Vercel sets the `VERCEL_*` variables itself; keep "Automatically expose System Environment Variables" on.

## File storage

Neon, from Vercel: **Storage → the database → Open in Neon**.

1. On the **Object storage** page, create a bucket called `reports` and choose **Private**. This cannot be changed later.
2. In Vercel, under **Settings → Environment Variables**, set `STORAGE_BUCKET` to `reports`, then deploy again.

Vercel's Neon integration already sets the address, region and keys, as `AWS_ENDPOINT_URL_S3`, `AWS_REGION`, `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`. The app reads them when `STORAGE_BUCKET` is the only `STORAGE_` setting. For any other store, or a key of your own, set all five by hand.

| Setting | Neon | Supabase | Cloudflare R2 |
| --- | --- | --- | --- |
| `STORAGE_ENDPOINT` | `AWS_ENDPOINT_URL_S3` | `https://<project>.storage.supabase.co/storage/v1/s3` | `https://<account>.r2.cloudflarestorage.com` |
| `STORAGE_REGION` | `ap-southeast-1` | `ap-south-1` | `auto` |

Before each upload the app makes sure the bucket accepts files from this site's pages and no other's. Previews that share a bucket keep the ten newest addresses. Give production a bucket of its own. Supabase has no such rule: there the signed link alone protects the bucket.

## Demo accounts on a test site

Set `DEMO_PASSWORD` in Vercel for **Preview only**, then deploy. The build makes `investor@demo.test`, `business@demo.test` and `engineer@demo.test` with that password and extra answers (`scripts/preview-demo.ts`). The two staff ones skip two-step sign-in, so keep the site private while they exist. Production ignores the setting.

- An account that someone else opened with one of these addresses is deleted with all it holds, and a new one is made. An account the build made before keeps its content.
- The investor gets a made-up "Sample portfolio" of five companies and a watchlist "Banks I watch", once and only if it has none. What someone changes or deletes afterwards is left as it is.
- A new password signs everyone out. A build that changes nothing does not.

**Before launch, retire them:** remove `DEMO_PASSWORD` from Vercel and deploy the preview once more. That build removes their sign-in and sessions, turns off two-step sign-in and makes them ordinary investors. The build log says "taken out of use". Do this for each preview that has its own database. What the accounts hold stays, the sample too, and nobody can sign in to see it. Setting a password again brings it back as it was left. The sample is given once in an account's life.

The same step makes the file bucket named in `STORAGE_BUCKET` if it is missing. It is always private.

## Google sign-in

Create a **Web application** client in Google Cloud Console.

- Authorised JavaScript origins: `http://localhost:3000` and the production origin.
- Authorised redirect URIs: `<origin>/api/auth/callback/google` for each.

Staff, and anyone with two-factor on, must use a password and code. Google sign-in would skip the second step, so it is refused for them.

## Accounts and roles

There are no seeded accounts and no default passwords.

> Role changes end that person's sessions, and an admin role has no effect until they turn on two-factor. A remote database is refused unless `ALLOW_REMOTE_USER_ADMIN=true` is set for that one command.

1. Sign up at `/signup`.
2. An operator grants the role:

   ```bash
   node --env-file=.env scripts/manage-user.mjs set-role <email> business_admin   # or staff_engineer
   ```

3. Turn on two-factor. **Until then the account acts as an investor**, whatever its role says.
4. To retire an account, lock it. After a leak, rotate `BETTER_AUTH_SECRET` too.

   ```bash
   node --env-file=.env scripts/manage-user.mjs lock <email>
   ```

## Email disabled mode

Email is off until a sending domain is set up. Every journey works without it.

**The switch.** `emailEnabled()` in `src/server/email/index.ts` is true only when `AUTH_EMAIL_ENABLED=true`, `RESEND_API_KEY` and `RESEND_FROM_EMAIL` are all set.

**While email is off**

- Sign-up creates the account without verifying the address. Nothing requires `emailVerified`.
- Sign-in is email and password, plus Google if configured.
- Reset and verification endpoints return `NOT_CONFIGURED` (503) and create no code or token.
- The forgot-password page tells the user to contact us through the grievance page.
- The digest is in the app only.

**Resetting a password by hand**

First confirm that the person owns the account. Then:

```bash
node --env-file=.env scripts/manage-user.mjs reset-password <email>
```

It sets a random temporary password, ends the user's sessions, and prints the password **once**. Share it through a password manager or a call, never by chat or plain email. The user can change it after signing in.

**Turning email on**

1. In Resend, add a **subdomain** such as `mail.<domain>`. This protects the main domain's reputation.
2. Add the SPF, MX and DKIM records it shows, and wait for **Verified**.
3. Add a DMARC record. Start with `p=none`, watch, then move to `quarantine`.
4. Create a sending-only key.
5. Set the three variables and redeploy. New sign-ups must then confirm their address, and password resets go by email.
6. Existing users who never confirmed an address are asked to confirm at the next sign-in.

## Rules for auth code

- Codes, tokens and links go only by email. Never in a response, a log or the screen.
- The reset response is the same whether or not the account exists.
- The proxy is never the only check. Every page and route checks the session on the server.
- Better Auth hashes passwords (scrypt). `scripts/manage-user.mjs` uses the same function.
- After adding a Better Auth plugin, compare its fields with `prisma/schema/auth.prisma` and write a migration.
- Do not use Better Auth below 1.7.16 or Next.js below 16.4.6. Older versions have known holes.

## Check your setup

```bash
npm run typecheck
npm run lint
npm test
TEST_DATABASE_URL="postgresql://copilot:copilot@localhost:5432/copilot_test" npm run test:integration
npm run build
```

Then, in the browser: sign up, sign out, sign in, open an admin page as an investor (it must refuse), and change the session cookie by hand (it must sign you out).

## Contact details to set before launch

The grievance page and the forgot-password page show who to write to. Set both in the host's environment settings, then redeploy:

| Variable | What it is |
| --- | --- |
| `GRIEVANCE_OFFICER_NAME` | The grievance officer's name, as it should be shown. |
| `GRIEVANCE_CONTACT_EMAIL` | An address someone reads. |

While they are unset, both pages say that no contact address is published and that a password cannot be reset on the test version. Never fill in a made-up address.

Once set, someone who lost their password can write in. Confirm the account is theirs, then run `scripts/manage-user.mjs` to set a temporary password.

