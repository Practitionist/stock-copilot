# ADR-0001: Host on Vercel, with Workflow and Schedules for jobs

- **Status:** Accepted. Where data is kept is replaced by [ADR-0009](ADR-0009-neon-now-supabase-before-customers.md)
- **Date:** 2026-12-24. Changed 2026-12-25: the database and files moved from Neon and Vercel Blob to Supabase, which has a Mumbai region

## Context

The app needs streaming answers that run for up to a minute, memos that run for minutes, document ingestion with several steps, and jobs that survive a restart. A host whose scheduled functions stop after seconds would leave us to build retry and progress ourselves.

## Decision

- Host the Next.js app on Vercel.
- Use Vercel Workflow for multi-step jobs, and Schedules to start them.
- Store documents in Supabase Storage. Call models through the AI Gateway.
- Keep all state in Postgres on Supabase, in Mumbai, with no in-memory fallback. If the database is down, a request fails and says so.
- A preview brings its own database up to date while it is built. A production build never touches data.

## Alternatives considered

- **Our own containers:** full control, and more to run than a small project should.
- **A separate queue such as Temporal or Inngest:** good tools, one more vendor. Revisit if Workflow falls short.

## Consequences

- Fewer parts to build and one place to look.
- More dependence on one vendor. The data stays in plain Postgres, and jobs are ordinary functions wrapped in steps, so leaving is work but possible.
- A merge to `main` deploys to production, so merges need the same care as releases.
