# The harness

The harness is everything around the model: limits, tools, evidence, safety and records. It lives in `src/server/ai`. Most of the product's trust comes from here, not from the model.

| Part | Folder | Job |
| --- | --- | --- |
| Config | `config.ts` | Limits, prices per token, on or off |
| Gate | `policy/` | Allow, reframe or decline |
| Prompts | `prompts/` | Versioned system prompts |
| Tools | `tools/` | What the model may call |
| Evidence | `evidence/` | Gives out ids, cleans document text |
| Runtime | `runtime/` | Runs the model behind a small interface |
| Checker | `validation/` | Accepts or rejects a draft |
| Diff | `diff/` | Compares two filings by sentence |

## Limits

Each model call has a ceiling on steps, output tokens, total tokens, time and cost. The whole run has its own ceiling on top. From `config.ts`:

| Role | Steps | Time | Cost ceiling |
| --- | --- | --- | --- |
| Quick agent | 8 | 30 s | $0.04 |
| Planner | 1 | 30 s | $0.06 |
| Worker, up to 5 | 6 | 110 s | $0.12 each |
| Writer | 1 | 80 s | $0.20 |
| Repair | 1 | 40 s | $0.15 |
| Single task | 1 | 45 s | $0.06 |
| **Whole quick run** | | 45 s | $0.08 |
| **Whole deep run** | | 280 s | $0.60 |

These are stops, not expected costs. When 70% of a budget is gone, tools are taken away so that the model writes with what it has.

**Budgets above the run:** per user per day and for the whole site per day. People without a plan or an unused top-up share at most 40% of the site's budget, so free use can never block paying users. An open run holds back its expected cost ($0.01 quick, $0.25 deep), not its ceiling. Free deep memos are also limited to 3 per network address per day; the address is stored only as a hash.

**Stopped calls.** A provider bills a call we stop, but reports no usage. We record an estimate from the size of the prompt and the time it ran, on the high side. Stopping an answer is refunded three times a day. After that it uses the allowance.

When a budget is used up, answers fall back to facts and passages, and the rest of the product keeps working.

An unknown model is priced at the most expensive rate. A config mistake can make budgets too strict, but not too loose.

## Where a run happens

Quick answers and deep memos both run inside the request that asked for them. **Deep memos do not use Vercel Workflow, for privacy:** a workflow keeps the inputs and outputs of every step in its own event log, which would put questions, holdings and drafts in a second store that our export and erasure do not reach.

- A lost connection does not stop a run. Asking again with the same key, or `GET /api/runs/[id]`, returns the result.
- `DELETE /api/runs/[id]` stops a run. So does erasing the account.
- If the server dies, the run cannot be resumed. It is failed and refunded, and the user asks again.

## Two nets for advice

1. **The gate** reads the words before a model is paid. Its rules are classes: who acts, what they do with money, how they ask. Hindi is first brought into one spelling, Devanagari included. The questions it was written against are in `policy/questions.json`.
2. **The answer itself** says whether advice was asked for (`asksForAdvice`), in the same call, for quick answers and reports. When it says yes and the gate did not, our note goes first and the headline may not pick a company. It cannot undo the gate, so an order in a document cannot switch anything off.

The second net matters: on oblique questions such as "has it got legs?" the rules catch well under half. Without AI only the first net is there. A plan shows no note; the report made from it does.

**When the checker changes,** change the page that tells users what it does: `src/app/(public)/methodology/answers`.

## Evidence ledger

Each run has one ledger. When a tool returns something, the ledger gives it an id: `f1` for a fact, `p1` for a passage. The model may cite only these.

- Only our code creates ids, so a citation cannot point at something invented.
- The checker compares against exactly what the model was shown.
- A missing value is a fact too, with "Not available" and the reason.
- The audit record keeps ids and labels, not whole documents.

## Text without a source

Some text has no citation next to it, so the model does not get to write it freely.

- **Section titles** come from a fixed list, with a company name if needed.
- **Gaps** are rebuilt from one template, "Not in the sources we have: …". Anything that says more is replaced by a general line.
- **Causes** in an answer about a person's own document must stand in one sentence of a cited passage, in the speaker's words (`validation/cause.ts`). A note about what the document lacks names exactly what is missing, such as guidance on margins. What a document says is not sorted into good and bad.
- **Follow-up questions** are dropped if they contain an accusation, a figure or advice.

## Untrusted text

Filings, file names and uploads are written by strangers. There are three layers:

1. **Clean.** Hidden characters are removed. Sentences that read like orders to an AI are cut and marked.
2. **Fence.** The rest is wrapped in a tag that says it is data. The text cannot close its own tag.
3. **Contain.** Even if a trick works, tools only read, they are bound to the current user, and the checker still applies.

## Runtime port

`runtime/port.ts` defines `AgentRuntime.run(request)`. Tools, prompts and screens depend on this and not on the AI SDK. Swapping the runtime means writing one adapter. This also makes a fair trial of other runtimes possible.

The current adapter, `ai-sdk.ts`:

- calls models through the Vercel AI Gateway, by id from the environment;
- asks providers not to train on our data;
- records no inputs or outputs in telemetry;
- tries the fallback model once if the first one fails, but not after a timeout or when out of budget;
- returns a result and never throws. Tokens and cost include failed attempts.

## Context order

1. System rules, the same each time, so the provider can cache them.
2. The job prompt.
3. The lens, last, labelled as unable to change any rule.
4. The question, a short history and the evidence, in the messages.

## Records

Each run is an `AiRun` row: input, evidence, output, checks, model, prompt versions, tokens, cost and time. Each step is an `AiRunStep`. With these we can answer "why did it say that?" months later. The request id joins the run to logs, Sentry and Langfuse.

## Failure handling

| Problem | Response |
| --- | --- |
| A tool gets bad input | The model gets a readable error and can correct itself |
| A tool is slow or breaks | "This data could not be loaded." The run goes on |
| The model times out | Stop, refund |
| The draft has nothing that can be checked | No repair. Facts and passages, or what changed on the board. Refund |
| The model answers and draws no board | For figures of a company we hold, our rules draw it. Not for a question about a document, a meaning or advice, nor when the person wants the board left alone. A what-if only when the question gives every input |
| We hold nothing on the company, or the name fits several | A plain reply before any model is asked. Not charged |
| The model returns the wrong shape | Fallback model, once |
| The user cancels | Stop, status `CANCELLED`, refund for the first 3 a day |
| The second advice check says yes, or fails | Facts and passages only, refund |
| The server dies | A job fails runs older than 6 minutes and refunds them |
| AI is off, no consent, or the daily budget is used | `FACTS_ONLY`, not charged |
