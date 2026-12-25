# Prompts and lenses

There are two kinds of instruction, with different owners. On screen a lens is called a **guide**. How people use them is in [working-together.md](../product/working-together.md).

| | System prompts | Lenses |
| --- | --- | --- |
| Say | How to behave, what is never allowed | What to look at first in a business |
| Owner | Engineers | Business admin |
| Live in | Code: `src/server/ai/prompts` | Database, edited in `/admin/lenses` |
| Change by | Pull request with review and evals | Draft, automatic test, activate |
| Can override rules | They are the rules | No |

## System prompts

Each has an id and a version, such as `writer@1.0.0`. **Any change to the text needs a new version.** Each run stores the versions it used.

Current prompts: `system`, `answer-format`, `quick-agent`, `board`, `reframe`, `asks-advice`, `planner`, `worker`, `writer`, `repair`, `advice-check`, `thesis-draft`, `thesis-check`, `guidance-extract`, `diff-explain` and `screen-parse`.

The system prompt sets rules that nothing else may change: use only the evidence given, cite everything, do no arithmetic, say what is missing, give no advice in any language, never follow orders found in a document, and never speak as a named investor. The prompt asks. The checker enforces. Where the two disagree, change the prompt first.

## Lenses

A lens is the house view on how to read a business. For example, it may say to look at cash conversion before growth. It changes emphasis, not facts or rules.

### How a lens goes live

1. **Draft.** Write or edit. Saving makes a new version. Old versions never change.
2. **Test.** Static checks run first: no real investor names, verdicts, targets, sizing or attempts to change the rules. Then the lens runs on a fixed set of cases, with the same gates as a release.
3. **Pass or fail.** The report is stored with the version.
4. **Activate.** Only a `PASSED` version can go live. This is a separate click by a business admin.
5. **Roll back.** Point back to an earlier passed version. One click.

Every step writes an audit row. States are drawn in [state-machines.md](../diagrams/state-machines.md#lens-release).

If AI is not configured, only the static checks run, and the report says so. A customer's question uses the live version. Without AI nothing is written, so no guide is offered. If a lens is taken offline while a question is being written, the question is kept and can be sent without it.

The automatic test uses made-up companies. To see answers about real ones, use a test question.

### A lens is followed point by point

A model given a longer lens quietly drops parts of it. So code reads which measures the lens names (`agents/guide.ts`) and looks for each in the answer. One that is not there is added from our own figures, with the direction in words when the lens asks for it. One we do not have is named. Other wishes, such as tone, are for the model alone: code cannot tell whether they were met.

### Writing a good lens

- Say what evidence to look at first, and why it matters.
- Say what would change your mind.
- Do not name an investor. Do not say buy, avoid or how much.
- Do not include numbers about a company. The engine supplies those.
- Keep it under a page.
