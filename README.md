# Stock Copilot

**The stock research copilot that shows its sources.**

Ask about a company in plain English. Get an answer in which every number can be opened to see its source. It is built for people in India who invest for themselves, and covers US filings too.

**This is a research and education tool, not investment advice.** It never says buy, sell or hold, and gives no target prices or position sizes. It is not registered with SEBI as a research analyst or investment adviser.

"Stock Copilot" is a working name.

## How it works

- **Code computes the numbers.** Ratios, accounting checks and valuations come from tested formulas over published statements.
- **AI explains them.** It may use only the evidence we give it. A checker written in code removes any number, quote or claim it cannot match to a source.
- **Missing means "Not available",** with the reason. Nothing is estimated.

What it knows today: the public US filings of eight American and four Indian companies. Wider Indian coverage needs a data licence. You can upload a report as a PDF and ask about it; only you can see it.

## Run it

You need Node.js 22.18 or later, and Docker or a local Postgres 16 with pgvector.

```bash
docker run --name copilot-db -e POSTGRES_USER=copilot -e POSTGRES_PASSWORD=copilot -e POSTGRES_DB=copilot -p 5432:5432 -d pgvector/pgvector:pg16
cp .env.example .env     # set DATABASE_URL, DATABASE_URL_UNPOOLED and BETTER_AUTH_SECRET
npm install
npm run db:migrate
npm run db:seed -- --recorded   # twelve companies from recorded filings, no network needed
npm run dev
```

AI, email and payments are optional and stay off without keys. The [setup guide](docs/setup/better-auth-and-resend.md) explains each variable.

## Check it

```bash
npm run check:public       # no secrets or personal details
npm run typecheck && npm run lint
npm test                   # formulas, checker, rules
npm run test:integration   # needs TEST_DATABASE_URL, a local Postgres
npm run eval               # AI cases, on recorded responses without a key
npm run build && npm run test:e2e
```

## Find your way

| Folder | What is there |
| --- | --- |
| `src/app` | Pages and API routes |
| `src/components`, `src/features` | Interface parts |
| `src/contracts` | Shared types and schemas. Read these first |
| `src/server` | Domain modules: `finance`, `market`, `filings`, `ai`, `billing`, `privacy`, `auth` and others |
| `src/lib/brand.ts` | The product's name and pitch, in one place |
| `prisma` | Database schema and migration |
| `docs` | [Everything else](docs/README.md) |

Security reports: [SECURITY.md](SECURITY.md). The code can be read but not reused: [LICENSE](LICENSE).
