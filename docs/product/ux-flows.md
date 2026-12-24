# UX flows

Design direction: a calm research notebook. Cool white paper, ink-blue for actions, and highlighter yellow **only** for sources. Light first, dark supported. Tokens are in `src/app/globals.css`. Decision record: [ADR-0003](../adr/ADR-0003-frontend-research-notebook.md).

## Rules for every screen

- One main action.
- Works at 360 px wide with no sideways page scroll.
- Plain English. Explain a term the first time it appears (`METRICS[].plain`).
- A missing value says "Not available" and why.
- Gains and losses use a sign or a word, never colour alone.
- Touch targets are 44 px on phones. Body text is 16 px and never below 13 px.
- Loading, empty and error states are designed, not left blank.

## Main flows

**First visit.** Search result or shared link, then a public company page. The visitor reads real numbers with sources. "Ask about this company" leads to sign-up, then back to the same company.

**First session.** Sign up, choose market and explanation level, give consent, then ask a first question. See the [onboarding flowchart](../diagrams/flowcharts.md#onboarding).

**Ask and verify.** Type a question. Progress lines appear ("Reading the FY2026 annual report"). The checked answer arrives in one piece. Tap a yellow mark to open the source.

**Save a thesis.** From an answer or a company page, choose "Save as thesis". Edit the drafted reasons. Each one is either a number check or a text check. Confirm to save.

**A thesis changes.** A filing lands and the inbox shows "Your thesis on X moved to watch". The user opens it to see which reason changed, the observed value and the source. The screen never says what to do with the shares.

**Upload a report.** Choose a PDF and link a company. It is read while the user waits, then they can ask. If it cannot be read, the reason is shown and nothing is stored.

**Import a portfolio.** Paste or upload a CSV. Fix unmatched rows. Confirm. See weights and the holdings without a thesis.

**Hit a limit.** The message says which allowance ran out, when it resets and what can be done. Saved work stays readable.

## Screens

| Area | Paths |
| --- | --- |
| Public | `/`, `/companies`, `/companies/[exchange]/[symbol]`, `/pricing`, `/methodology`, `/corrections`, `/legal/{terms,privacy,disclaimer,data-sources,grievance}` |
| Sign-in | `/login`, `/signup`, `/forgot-password`, `/reset-password`, `/two-factor` |
| Investor | `/welcome`, `/home`, `/ask`, `/ask/[conversationId]`, `/theses`, `/theses/new`, `/theses/[id]`, `/screener`, `/compare`, `/watchlists`, `/portfolio`, `/inbox`, `/documents`, `/billing`, `/settings`, `/settings/privacy` |
| Business admin | `/admin`, `/admin/lenses`, `/admin/lenses/[id]`, `/admin/customers`, `/admin/plans`, `/admin/corrections` |
| Staff | `/admin/system`, `/admin/runs`, `/admin/runs/[id]`, `/admin/jobs` |
