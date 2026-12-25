# Tool catalogue

Tools are how the model reaches our data. They live in `src/server/ai/tools`.

## Rules for every tool

- **Read-only, with one exception.** `editBoard` changes the board of this conversation. Every change is a version, and undo takes it back. `draftThesis` only prepares a draft for the user to confirm.
- **No user id in the input.** The user comes from the session, when the run starts.
- **Typed input** with zod. Bad input returns a readable error.
- **A time limit and a size limit.**
- **Results carry ids** the model can cite.
- **No SQL, no web browsing, no free arithmetic.**

## The tools

| Tool | Does | Scope | Time limit |
| --- | --- | --- | --- |
| `resolveCompany` | Finds a listed company by name or symbol | Public | 5 s |
| `getFacts` | Numbers for one company. Up to 12 metrics and 8 periods | Public | 8 s |
| `getForensics` | Accounting scores and red flags | Public | 8 s |
| `getFunding` | What a bank or finance company owes: borrowings, deposits, equity to assets. Deposits are never called debt | Public | 8 s |
| `compare` | The latest yearly value of up to 8 metrics for 2 to 10 companies | Public | 10 s |
| `runScreen` | Companies that meet number filters | Public | 10 s |
| `calculate` | Runs one named formula and returns a new citable fact | Public | 3 s |
| `searchFilings` | Passages from filings, plus the user's own uploads | Public and own uploads | 10 s |
| `diffFilings` | Sentences added, removed or changed between two filings | Public and own uploads | 15 s |
| `getThesis` | The user's saved theses and latest checks | User | 5 s |
| `getPortfolio` | Companies held and each one's share. No quantities or amounts | User, only when ticked | 8 s |
| `draftThesis` | Prepares a thesis from the user's own reasons | User | 5 s |
| `editBoard` | Adds, changes, moves or removes blocks on the board | User | 30 s |

Memo workers do not get `getThesis`, `draftThesis` or `editBoard`. The writer of a memo gets only `editBoard`.

## Notes

**`calculate` closes a loophole.** Without it, the model would do sums in its head. Each input must be either a fact already in the run or a number the user typed. The model cannot slip in a number of its own and turn it into a citable fact. The formulas are listed in [finance-engine.md](finance-engine.md#calculations-the-ai-can-ask-for).

**`getThesis` returns no ids.** What the user wrote is context, not evidence. The copilot cannot use the user's own belief as proof of it.

**`getForensics` returns flag names without ids.** The model must cite the numbers behind a flag, not the flag.

**A what-if takes only the reader's numbers.** Each assumption must be in the question, for the same measure, or in a cited fact. `src/server/ai/board/what-if.ts` checks it.

**`editBoard` takes requests, not figures.** A block names companies and measures. `src/server/boards/resolve.ts` reads the values from the database when the board is opened. `src/lib/board/reduce.ts` decides what a board may hold and refuses unknown measures, measures that mean nothing for a bank, and two currencies on one axis. Notes pass the same checker as an answer, and the advice check. The model may correct a refusal once.

**`getPortfolio` gives weights only.** The model does not need to know how much money someone has.

## Adding a tool

1. Check that an existing tool cannot do it.
2. Define it with a schema, scope, time limit and size limit.
3. Return evidence through the ledger.
4. Add unit tests for bad input, another user's data and missing data.
5. Add eval cases that need it, and run the full set. A new tool can make other answers worse.

## Later

A public MCP server could offer the public tools to Claude or ChatGPT. The registry already has the shape for it. The block is the right to pass the data on. See [why-not.md](why-not.md#mcp).
