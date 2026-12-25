# ADR-0009: Neon in Singapore now, Supabase in Mumbai before real customers

- **Status:** Accepted. Replaces what [ADR-0001](ADR-0001-vercel-hosting-and-durable-jobs.md) says about where data is kept
- **Date:** 2026-12-25

## Context

The product needs a free home for its database and files while it is being tested. Supabase allows two free projects and both are in use. Neon's free plan has a database and file storage in Singapore, but no region in India.

## Decision

- Keep the database and uploaded files on **Neon, in Singapore**, and run the app beside them (`sin1`).
- **Move to Supabase, in Mumbai, before real customers join.** That needs new settings and a copy of the data, not new code. The steps are in [operations.md](../architecture/operations.md#move-to-supabase).
- Talk to file storage only through **S3**, which Neon, Supabase, Cloudflare and Amazon share, and use only what they all document. A private bucket is made by hand.
- **Sign the requests ourselves** (`s3-sign.ts`, about fifty lines). It is tested against Amazon's published examples.
- An upload link is for one PDF of one exact size at one address, and ends after 30 minutes. Where the store has such a rule, only our own sites may send files from a browser.

## Alternatives considered

- **The AWS SDK:** about 3 MB plus a dozen packages, for five kinds of request. It also adds checksums to links by default, which Neon's guide says must be switched off.
- **`aws4fetch`:** small and good, but last released in 2024, and it would replace only those fifty lines.
- **Refusing to overwrite with `If-None-Match`:** Cloudflare documents it for uploads. Neon and Supabase do not. A person could only replace their own waiting file, so we left it out.
- **Letting any `*.vercel.app` site upload:** simpler for previews, but anyone can have such an address. The rule names the site itself, or the ten newest preview addresses.

## Consequences

- Data is stored outside India for now. The privacy page says so.
- The free plan has [firm limits](../architecture/operations.md#neons-free-plan). It suits testing, not a launch.
- The size check depends on the store honouring a signed length. The server reads and checks every file again anyway.
