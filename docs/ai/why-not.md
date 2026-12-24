# Why not LangGraph, eve, MCP or A2A

Each is a reasonable tool for someone. This page records why we are not using it now, and what would change our mind.

## Short version

| Item | Decision | Reason | We would look again if |
| --- | --- | --- | --- |
| LangGraph | Not used | We needed one loop and one fan-out, which is a few hundred lines | A fair trial shows a clear gain |
| eve | Not used now | A framework for whole agents. We already have the parts, behind our own interface | Same trial |
| MCP inside the app | Not planned | Our agent and tools share one codebase | We need tools that someone else hosts |
| Public MCP server | Deferred | We lack the right to pass on data | Data rights are signed |
| A2A | Not planned | It connects agents from different companies. We have no such partner | A signed partner asks for it |

## LangGraph

LangGraph runs agents as graphs with saved state. LangSmith is the tracing and testing product from the same company. **Langfuse is like LangSmith, not like LangGraph.** We use Langfuse for traces and the AI SDK for the loop.

What LangGraph offers, and what we use for it:

| Need | What we use |
| --- | --- |
| Loop of model and tools | AI SDK |
| Parallel workers | `Promise.all` within one run |
| Surviving a restart | Vercel Workflow for data jobs. An answer that loses its server is failed and refunded |
| Saved state | Our own Postgres tables, which we need for audit anyway |
| A person approving a step | Normal screens. Drafts are saved only when confirmed |

It is a sound library. If our flows grew many branches with long human pauses, it would be worth another look.

## eve

eve is Vercel's framework for durable agents. It would also tie us to the platform. Our agent runs behind a small interface (`AgentRuntime`), so trying it later is cheap.

## The trial, if we run one

- The same eval cases, tools, prompts and models on each runtime.
- Compare quality gates, cost per answer, speed, and recovery after a killed process.
- Switch only for a clear quality gain or something we need and lack. Taste is not a reason.

## MCP

MCP is a standard way for an AI app to use tools hosted elsewhere.

**Inside our app** it would put a network call and a protocol between our agent and our own functions. A function call is faster, simpler and typed.

**As a product** it is attractive. People could ask Claude or ChatGPT about companies using our checked numbers.

1. The data licence lets us pass data to a third-party assistant.
2. It is settled how our disclaimer and AI disclosure travel with the answer. We do not control the text the other assistant writes, and our checker does not run there.
3. There is sign-in, usage limits and billing for it.

Our tool registry would make the server itself a thin layer.

## A2A

A2A lets agents from different organisations talk to each other. Building for a partner we do not have adds a public attack surface for no user benefit.
