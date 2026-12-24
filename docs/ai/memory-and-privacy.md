# Memory and privacy

Decision record: [ADR-0008](../adr/ADR-0008-memory-and-dpdp.md). Legal duties are in [security-privacy.md](../architecture/security-privacy.md#dpdp-duties).

## What the copilot remembers

**Only what the user saves or can see.**

| Remembered | Where the user sees it | How to delete it |
| --- | --- | --- |
| Theses and claims | `/theses` | On the thesis |
| Watchlists and saved screens | `/watchlists`, `/screener` | On each |
| Holdings | `/portfolio` | On each, or the whole portfolio |
| Conversations | `/ask` | On each conversation |
| Uploads | `/documents` | On each |
| Preferences | `/settings` | Change them |

There is no hidden profile. The copilot does not note that someone "likes small caps" or "is nervous about debt".

## How memory is used in an answer

- **This conversation:** recent turns are included, shortened.
- **Theses:** read when relevant, as context and not as evidence.
- **Portfolio:** only when the user ticks "include my portfolio" for that question. The model gets weights, not amounts.
- **Other conversations:** never searched.

## Why not automatic memory

It would be convenient. We are not building it now because:

1. It means profiling behaviour, which needs its own clear, separate consent.
2. A tool that learns someone's habits and adapts to them moves closer to personal advice, which is a regulated activity.
3. People should be able to see and correct what is known about them. Guesses are hard to show and correct.

If built, it must be opt-in, visible as a plain list, editable, off by default, and never used to suggest an action.

## The user's controls

In `/settings/privacy`:

- **See** what is stored, why, for how long, and which companies process it.
- **Download** everything as a file.
- **Correct** a mistake, directly or by request.
- **Delete** one item, or the whole account.
- **Withdraw consent** for AI processing. AI stops and everything else keeps working.
- **Name a nominee.**
- **Raise a grievance**, with a date by which we reply.

The law names access to a summary, correction, erasure, withdrawal, grievance and nomination. It does not name a download. We add it because people should be able to leave with their work.

## AI providers

- Questions and evidence go to a model provider through the AI Gateway. The privacy notice names them.
- We ask for no training on our data.
- Data may be processed outside India. The notice says so.
- Nothing is sent without `AI_PROCESSING` consent. This includes turning a question or a thesis reason into numbers to search by meaning. Every filing search must say whether that is allowed (`allowEmbedding`); without consent, or when AI is off or over budget, the search uses keywords only.
