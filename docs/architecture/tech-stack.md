# Tech stack

What we chose, why, what we rejected, and what would change our mind. Versions are in `package.json`.

| Concern | Choice | Why | Rejected | Look again when |
| --- | --- | --- | --- | --- |
| App framework | Next.js 16, React 19, strict TypeScript | One language for screens and server. Public pages render on the server, which helps search | Separate API and front end: two deploys | A second client, such as a mobile app, needs its own API |
| Hosting | Vercel | Best support for this Next.js version, streaming, and built-in durable jobs | Hosts with short scheduled functions: weaker support for long AI runs. Own servers: more to run | A rule or a customer needs hosting in India |
| Database | Neon Postgres, in Singapore, until real customers join. Then Supabase, in Mumbai ([ADR-0009](../adr/ADR-0009-neon-now-supabase-before-customers.md)) | One store for facts, text, vectors, ledger and limits. Plain Postgres, so it can move | A separate vector database, Redis, MongoDB: more systems to keep in step | Vector search misses its target with millions of passages |
| Data access | Prisma 7 | Typed queries, one migration history | Drizzle: fine, but no reason to switch. Raw SQL everywhere: loses types | Better Auth or Next.js stops supporting it |
| Search | Postgres full text plus pgvector, joined by rank fusion | Exact words and meaning both matter in filings | Vector only: misses exact terms. Elastic: another service | Retrieval tests fall under target |
| AI library | AI SDK 7 | Typed tools, structured output, easy model swaps | LangGraph and others. See [why-not.md](../ai/why-not.md) | A measured trial shows a clear gain |
| Model access | Vercel AI Gateway | One key, fallback, model ids in config | Direct vendor SDKs: more code per vendor | Data terms or price become a problem |
| Models | Haiku for quick, Sonnet for deep, Gemini Flash as fallback | Low cost for short answers, stronger reading for memos | One big model for everything: too costly | Each time evals run on new models |
| Long jobs | Vercel Workflow and Schedules | Steps survive restarts, and we run no queue | A queue vendor, Temporal: more to operate | A job needs features it lacks |
| Files | Neon Object Storage, through S3 | Private, next to the database, same account. Any S3 store works | The AWS SDK: megabytes for five kinds of request. Vercel Blob: its own API | With the database |
| Sign-in | Better Auth | Sessions in our own database, two-factor, no per-user fee | Clerk, Auth0: cost and data outside our database | We need enterprise sign-on |
| Payments | Razorpay | UPI, cards and subscriptions in India | Stripe: limited for new Indian businesses (unverified). Cashfree: a fair second choice | We sell outside India |
| UI | Tailwind 4, Base UI primitives, our own components | Accessible behaviour, our own look | A full component kit: looks generic and is hard to change | The component set grows beyond what we can maintain |
| Charts | lightweight-charts, plus small SVG charts | Small and good at price data | Large chart libraries | We need many chart types |
| Exact decimals | decimal.js | Money must not drift | Plain floats for money | Not expected |
| PDF text | unpdf | Runs in a serverless function | Paid OCR services | Many uploads turn out to be scans |
| Validation | zod 4 | One schema for types, forms and AI output | Hand-written checks | Not expected |
| Tests | node:test, Playwright, axe | Built in, fast, few dependencies | Jest, Vitest: no missing need | We need features node:test lacks |
| Errors | Sentry | Errors, speed and releases in one place | Logs only | Cost |
| AI traces | Langfuse | Cost per step and quality scores, open source | LangSmith: tied to LangChain. Our own tables only: no trace view | Privacy rules require self-hosting. Langfuse allows it |
| Email | Resend | Simple | Not needed until a domain exists | Delivery problems |

## Rules for adding a dependency

1. Name the problem it solves today.
2. Check that Postgres, the platform or 50 lines of code cannot solve it.
3. Check licence, upkeep and size.
4. Write an ADR if it is hard to undo.
