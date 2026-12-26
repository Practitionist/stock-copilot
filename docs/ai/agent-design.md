# Agent design

Decision record: [ADR-0006](../adr/ADR-0006-copilot-agent-architecture.md). The numbers here are starting values. Change them only with an eval run that shows why.

## The core idea

An AI model is good at reading and explaining. It is bad at arithmetic and at admitting it does not know. So we split the work:

- **Code** finds the evidence, does the maths and checks the result.
- **The model** decides which evidence to look at and explains it in plain English.

The model never sees a number we did not give it, and never shows a number we did not check.

## Three shapes

| Job | Shape | Limits |
| --- | --- | --- |
| Quick answer | One agent with tools | 8 steps, 30 seconds |
| Deep memo | Planner, then up to 6 workers in parallel, one for each step, then a writer | Under 5 minutes in total |
| Reading tasks: thesis check, promises, filing changes, thesis draft, screen text | One model call with a fixed output shape, around code | 45 seconds |

All three share the same tools, evidence ledger, checker and audit record.

### Quick answer

One agent chooses tools, reads results, and writes when it has enough. Most questions need this and no more. The last allowed step has its tools taken away, so the agent must write instead of running out of steps with nothing to show.

### Deep memo

1. **Planner** writes 3 to 6 plain steps that do not overlap. The person can change them. Work and charging start only when they approve. A plan waits 24 hours and starts one run at most. A person can ask for 20 plans a day. Only a started report counts towards the free daily limit of a network. The planner is told what we hold, and code drops a step or a board part that we cannot do for that company. The report gives each approved step, or says which one is missing and why. It is charged only when it was written and at least half the steps are in it. What the writer does not draw of the promised board, code draws.
2. **Workers** run at the same time. Each does one task with tools and returns findings with citations. Findings that fail the checker are dropped before writing.
3. **Writer** turns the findings into a memo. It has no tools and cannot add evidence.
4. **Checker** works as for a quick answer.

**Workers are split by evidence, not by job title.** For example: this year's report, last year's report, the numbers, the peers. A "fundamental analyst agent" and a "technical analyst agent" would mostly re-word numbers that code already worked out.

### Reading tasks

Code does what it can first. The model is called only when text must be read.

- **Thesis check:** number claims are compared by code. Text claims get an AI read, and must come back with exact quotes.
- **Promises:** the model proposes quotes. Code checks each quote is really in the document.
- **What changed:** code compares sentences and finds what was added, removed or changed. The model only explains which changes matter.
- **Screen text:** rules read the request first. The model handles what is left and may use only known metrics.

## The loop

```mermaid
flowchart TD
  Q["Question"] --> G{"Policy gate<br/>rules only"}
  G -->|attack or out of scope| D["Decline, offer an alternative"]
  G -->|asks for advice| F["Reframe: evidence on both sides"]
  G -->|fine| B{"Consent, budget<br/>and allowance"}
  F --> B
  B -->|no consent or budget| L["Show facts and passages only"]
  B -->|no allowance| N["Explain the limit"]
  B -->|yes| M["Model picks tools"]
  M --> T["Tools run<br/>read-only, typed, timed"]
  T --> E[("Evidence ledger<br/>f1, f2, p1, p2")]
  E --> M
  M -->|enough, or out of steps| W["Draft with citations"]
  W --> V{"Checker<br/>code only"}
  V -->|pass| S["Store and show"]
  V -->|first failure| R["Repair once"]
  R --> V
  V -->|second failure| X["Remove unsupported parts<br/>list what is missing"]
  X --> S
```

## The policy gate

It runs before anything is spent. It uses rules, because a model should not decide what is allowed.

| Decision | When | What the user gets |
| --- | --- | --- |
| Allow | A normal question | An answer |
| Reframe | "Should I buy X?", targets, "best stocks", in English, Hindi or Hinglish | Evidence for and against, and a note that we do not give a view |
| Decline | Prompt attacks, F&O tips, crypto, unrelated topics | A short reason and something we can do |

Reframing is better than refusing. The person has a real question, and we can help with the part we are allowed to answer.

## The checker

`src/server/ai/validation/answer.ts`. It is code, and no model takes part. A block passes only if:

1. it cites at least one id, and every id exists in this run;
2. every number matches a cited fact or appears in a cited passage, with the same unit, currency and direction;
3. numbers written as words ("doubled", "twenty percent") appear in the source;
4. every quotation of three or more words is word for word in a cited passage;
5. each number sits with the right measure, period, company and direction, and rounding moves it by at most 1%;
6. statements in words reuse the words of a cited passage, and accusations are in that passage;
7. it contains no advice language and is written in Latin letters.

The headline follows the same rules.

**What it does not prove.** It compares words and figures, not meaning, so it cannot tell if a conclusion drawn from a real source is right. The answer says so. Known blind spots are in [evals.md](evals.md).

## When the draft fails

Statements in words must reuse the words of a cited passage. In production, a second and cheaper model then reads the finished answer once for advice; if it does not clear the text, the reader gets facts and passages instead.

**Management targets.** A target is marked met or missed only when the quote names the measure, holds the number in the right unit and currency, and says plainly whether it means a quarter or a full year. Half years, nine months and unclear periods are shown as not checkable. Each batch of passages is marked read in the same transaction that stores its promises, so a stopped job loses nothing.

One repair, with the list of problems. If it fails again, the unsupported parts are removed and the gaps are listed. Two attempts are enough. More would cost time and money, and would teach the model to hide problems rather than fix them.

**Last touches, by code** (`src/server/ai/agents/polish.ts`). A sentence that only repeats the headline goes. What we lack moves from the evidence to "What we could not find", with the reason. A comparison of many names its year and lists every place. After a question for advice, "both sides" is promised only when both are there, and for several companies only when each has both: one in favour and the other to worry about would be a tip.

**Beside every answer** (`src/server/ai/beside.ts`): that a newer annual report has been filed than the accounts we hold, and in which currency the accounts are. The board says the same.

| Outcome | Meaning | Charged |
| --- | --- | --- |
| `VERIFIED` | Everything passed | Yes |
| `TRIMMED` | Some parts were removed | Yes, unless most was removed |
| `DECLINED` | Stopped by the gate | No |
| `FACTS_ONLY` | No AI. Facts and passages are shown | No |
| error | Something broke | No |

## Why not more agents

More agents cost more and are harder to follow. Anthropic reported that its multi-agent research system used about 15 times the tokens of a normal chat ([source](https://www.anthropic.com/engineering/multi-agent-research-system)). That pays off when the work splits into parallel reading, which is why only the deep memo uses it.

See [why-not.md](why-not.md) for LangGraph, eve, MCP and A2A.
