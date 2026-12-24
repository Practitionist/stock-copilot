# Observability

Four layers, joined by one request id.

| Layer | Tool | Answers |
| --- | --- | --- |
| App | Sentry | Is something broken or slow? Which release caused it? |
| AI | Langfuse | What did each step cost, how long did it take, did it pass? |
| Business and audit | Our Postgres | What happened, for whom, and was it charged? |
| Logs | JSON lines | What happened in this one request? |

**Status:** the hooks are built. Both services are off until their keys are set, and no dashboards or alerts exist yet.

## What leaves our system

| Sent to Sentry and Langfuse | Never sent |
| --- | --- |
| Request, run and user ids | Questions and answers |
| Tool and step names, times, tokens, cost | Holdings, theses, uploads |
| Model and prompt versions | Names and emails |
| Pass or fail, and kinds of issue | Text of a failed check |
| Error class names | Provider error messages, which can repeat the prompt |

The AI SDK's telemetry has `recordInputs` and `recordOutputs` set to false. The `log` helper accepts only simple values. A redaction test covers both.

The model provider must see the question and evidence to answer. That is covered by the `AI_PROCESSING` consent.

## What to watch

**AI quality:** first-time pass rate, trimmed share, declined share, kinds of issue, fallback use.

**AI cost:** cost per answer by type, daily spend against budget, tokens per step.

**Speed:** time to first progress, total time, slow tools.

**Data:** newest filing and price per source, failed documents, statements that failed an integrity check.

**Money:** held webhooks, ledger mismatches, refunds.

## Alerts to set up

| Alert | Start with |
| --- | --- |
| Pass rate falls | Below 85% over 50 runs |
| Cost per answer rises | 50% above the 7-day average |
| Daily budget nearly used | 80% |
| Data is stale | Two missed runs |
| Webhook held or failing | Any |
| Ledger mismatch | Any |
| Error rate | Above 2% for 10 minutes |

## "Why did it say that?"

1. Get the run id from the message or the user.
2. Open `/admin/runs/[id]`: status, model, prompt versions, steps, checks, cost.
3. Follow the evidence ids to stored facts and passages.
4. Follow a fact to its formula version and statement, then to the filing.
5. If the answer was wrong, see [operations.md](../architecture/operations.md#a-wrong-number-was-shown).

Reading a user's question needs a reason, and should be recorded in the audit log.
