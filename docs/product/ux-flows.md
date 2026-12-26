# UX flows

Design direction: a modern workspace. White, soft panels with quiet borders, one petrol accent for actions, and our charts as the colour. Highlighter yellow **only** for sources. Light first, dark equal. Tokens are in `src/app/globals.css`. Decision record: [ADR-0003](../adr/ADR-0003-frontend-research-notebook.md).

## Rules for every screen

- One main action.
- Works at 360 px wide with no sideways page scroll.
- Plain English. Explain a term the first time it appears (`METRICS[].plain`).
- A missing value says "Not available" and why.
- Gains and losses use a sign or a word, never colour alone.
- Touch targets are 44 px on phones. Body text is 16 px and never below 13 px.
- Loading, empty and error states are designed, not left blank.

## Main flows

**First visit.** The front page shows a question with its board, made by the same rules as in the app and cached (`src/features/landing`). A visitor types a question. It goes to `/start`, waits through sign-up in a cookie that only the server reads (`src/features/landing/waiting-question.ts`), and is asked at the end of the second welcome step. Or: a search result or shared link, then a public company page. The visitor reads real numbers with sources. "Ask about this company" leads to sign-up, then back to the same company.

**First session.** Two steps after sign-up: market with the agreements, then a first question. The explanation level is in settings. See the [onboarding flowchart](../diagrams/flowcharts.md#onboarding).

**Ask and verify.** Type a question in the large box at `/ask`. `@` names a company, `/` shows actions. Progress lines appear and are ticked off. The board fills on the right before the words are ready. The checked answer arrives in one piece. Tap a yellow mark to open the source, or a line such as "Added a chart of net margin" to go to that block.

**Change the board.** Say it ("add Wipro", "show 10 years", "undo") or do it on the board: companies and time at the top, a menu on each block, drag or arrow keys to move, undo and redo. A plain order uses no allowance. If the board was changed somewhere else, the newest version is loaded and the change is offered again.

**Come back.** `/boards` lists every board with its first chart in small. Rename in place. Delete with ten seconds to undo.

**On a phone** Chat and Board are two tabs. A dot marks a board that changed out of sight.

**Save a thesis.** From an answer or a company page, choose "Save as thesis". Edit the drafted reasons. Each one is either a number check or a text check. Confirm to save.

**A thesis changes.** A filing lands and the inbox shows "Your thesis on X moved to watch". The user opens it to see which reason changed, the observed value and the source. The screen never says what to do with the shares.

**Read a document.** Paste a link in the chat or on My documents, or choose a PDF. We work out what it is, and the person can correct it. It is read while the user waits, then they can ask. If it cannot be read, the reason is shown and nothing is stored.

**Import a portfolio.** Paste or upload a CSV. Fix unmatched rows. Confirm. See weights and the holdings without a thesis.

**Hit a limit.** The message says which allowance ran out, when it resets and what can be done. Saved work stays readable.

## Screens

| Area | Paths |
| --- | --- |
| Public | `/`, `/companies`, `/companies/[exchange]/[symbol]`, `/pricing`, `/methodology`, `/methodology/answers`, `/corrections`, `/legal/{terms,privacy,disclaimer,data-sources,grievance}` |
| Sign-in | `/login`, `/signup`, `/forgot-password`, `/reset-password`, `/two-factor` |
| Investor | `/welcome`, `/ask`, `/ask/[conversationId]`, `/boards`, `/theses`, `/theses/new`, `/theses/[id]`, `/screener`, `/compare`, `/watchlists`, `/portfolio`, `/inbox`, `/documents`, `/billing`, `/settings`, `/settings/privacy` |
| Business admin | `/admin`, `/admin/lenses`, `/admin/lenses/[id]`, `/admin/test-questions`, `/admin/test-questions/[id]`, `/admin/customers`, `/admin/plans`, `/admin/corrections` |
| Staff | `/admin/system`, `/admin/runs`, `/admin/runs/[id]`, `/admin/test-results`, `/admin/jobs` |
