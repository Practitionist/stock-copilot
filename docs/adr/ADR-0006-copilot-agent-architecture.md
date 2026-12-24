# ADR-0006: Copilot agents, runtime and checker

- **Status:** Accepted
- **Date:** 2026-12-24

## Context

Code computes every number and the model only explains. One model call over a fixed fact sheet works for a report on one company, but it cannot answer open questions, read several filings or compare them. We also wanted to know whether many agents would help. Anthropic reports that its multi-agent system uses about 15 times the tokens of a chat.

## Decision

- **Three shapes:** one agent with tools for quick answers; planner, up to five parallel workers and a writer for deep memos; single calls around code for reading tasks.
- Workers are split by evidence, not by job title.
- Tools are read-only, typed, time-limited and bound to the session user. No SQL, no browsing, no model arithmetic.
- An evidence ledger gives out ids. Answers may cite only those.
- **A checker written in code** accepts or rejects each part. One repair, then unsupported parts are removed and gaps listed. No draft text is shown.
- Use AI SDK 7 through the AI Gateway, behind our own `AgentRuntime` interface. A memo runs inside one streamed request of under five minutes. Vercel Workflow is used for data jobs. If memos outgrow one request, they move there.
- Advice questions are reframed as evidence on both sides, not refused.
- System prompts live in code. Lenses live in admin, with a test before release.

## Alternatives considered

- **LangGraph or eve:** possible later. See [why-not.md](../ai/why-not.md).
- **One big agent for everything:** slow and costly for memos.
- **Many role agents:** costly, and they mostly repeat each other.
- **Streaming tokens as they are written:** feels faster, but shows unchecked claims.

## Consequences

- The user waits a little longer and sees progress lines instead of text.
- The checker can reject good sentences. We accept that, and track it.
- A correct number with the wrong meaning can still pass. Evals cover this.
- Without an AI key the copilot still gives facts and passages.
